import { constants } from 'node:fs';
import { lstat, open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { parseDocument } from 'yaml';
import { PortableManifestSchema } from '@/server/lilka/harness/portable/portable-manifest.schema';
import {
  HARNESS_DIRECTORY_NAME,
  HarnessEventV1Schema,
  HarnessManifestSchema,
  type HarnessResourceType,
  WorkspaceManifestV1Schema,
} from '@/server/shared/schemas/harness-git.schema';

export type ProjectHarnessDiscoveryStatus = 'absent' | 'invalid' | 'pending_review' | 'adopted' | 'declined';
export type ProjectHarnessDiscovery = {
  status: ProjectHarnessDiscoveryStatus;
  harnessPath: string;
  manifestVersion: number | null;
  originId: string | null;
  resourceCounts: Partial<Record<HarnessResourceType, number>>;
  eventCount: number;
  diagnostics: string[];
};

@Injectable()
export class ProjectHarnessCreationDetectorService {
  async inspect(canonicalProjectRoot: string): Promise<ProjectHarnessDiscovery> {
    const portablePath = join(canonicalProjectRoot, HARNESS_DIRECTORY_NAME);
    const portableManifest = await this.readDocument(join(portablePath, 'lilka.json')).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (portableManifest) {
      const base = { harnessPath: portablePath, manifestVersion: 1, originId: null, resourceCounts: {}, eventCount: 0, diagnostics: [] };
      try {
        if ((await lstat(portablePath)).isSymbolicLink()) throw new Error('The portable root cannot be a symbolic link');
        const manifest = PortableManifestSchema.parse(JSON.parse(portableManifest));
        if (manifest.migration.incomplete) throw new Error('Portable initialization is incomplete');
        return { ...base, status: 'pending_review', originId: manifest.project.id };
      } catch (error) {
        return { ...base, status: 'invalid', diagnostics: [error instanceof Error ? error.message : String(error)] };
      }
    }
    return this.inspectRoot(portablePath);
  }

  async inspectRoot(harnessPath: string): Promise<ProjectHarnessDiscovery> {
    const base = { harnessPath, manifestVersion: null, originId: null, resourceCounts: {}, eventCount: 0, diagnostics: [] };
    try {
      const rootStats = await lstat(harnessPath).catch((error: NodeJS.ErrnoException) => (error.code === 'ENOENT' ? null : Promise.reject(error)));
      if (!rootStats) return { ...base, status: 'absent' };
      if (rootStats.isSymbolicLink()) return { ...base, status: 'invalid', diagnostics: ['A raiz do Harness não pode ser um link simbólico.'] };
      if (!rootStats.isDirectory()) return { ...base, status: 'invalid', diagnostics: ['A pasta do Harness existe, mas não é um diretório.'] };

      const manifestSource = await this.readDocument(join(harnessPath, 'manifest.yaml')).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (!manifestSource) return { ...base, status: 'absent', diagnostics: ['A pasta do Harness existe, mas não contém manifest.yaml.'] };

      const rawManifest = this.parseYaml(manifestSource, 'manifest.yaml') as { schemaVersion?: unknown };
      const manifestVersion = typeof rawManifest.schemaVersion === 'number' ? rawManifest.schemaVersion : null;
      const manifest = HarnessManifestSchema.parse(rawManifest);
      const workspace = WorkspaceManifestV1Schema.parse(this.parseYaml(await this.readDocument(join(harnessPath, 'workspace.yaml')), 'workspace.yaml'));
      const resourceFiles = await this.files(join(harnessPath, 'resources'), harnessPath, /\.(?:ya?ml|json)$/i);
      const declared = new Set(Object.values(manifest.resources).flatMap((entries) => entries.map((entry) => entry.path)));
      const diagnostics: string[] = [];
      const resourceDocuments = new Map<string, Record<string, unknown>>();
      for (const resourcePath of resourceFiles) {
        const source = await this.readDocument(join(harnessPath, resourcePath));
        const value = (resourcePath.endsWith('.json') ? JSON.parse(source) : this.parseYaml(source, resourcePath)) as Record<string, unknown>;
        resourceDocuments.set(resourcePath, value);
      }
      for (const declaredPath of declared) if (!resourceFiles.includes(declaredPath)) diagnostics.push(`Recurso declarado ausente: ${declaredPath}`);
      for (const resourcePath of resourceFiles) if (!declared.has(resourcePath)) diagnostics.push(`Arquivo de recurso não declarado: ${resourcePath}`);

      const toolSources = await this.files(join(harnessPath, 'resources', 'tools'), harnessPath, /\.(?:ts|tsx|py)$/i);
      const toolSourceSet = new Set(toolSources);
      for (const [definitionPath, definition] of resourceDocuments) {
        const match = definitionPath.match(/^resources\/tools\/([^/]+)\/tool\.yaml$/);
        const artifact = definition.artifact as { executor?: { type?: string; files?: Record<string, string> } } | undefined;
        if (!match || artifact?.executor?.type !== 'script') continue;
        for (const [sourcePath, expected] of Object.entries(artifact.executor.files ?? {})) {
          const fullPath = `resources/tools/${match[1]}/src/${sourcePath}`;
          if (!toolSourceSet.has(fullPath)) diagnostics.push(`Source de tool declarado ausente: ${fullPath}`);
          else if ((await this.readDocument(join(harnessPath, fullPath))) !== expected) diagnostics.push(`Source de tool divergente: ${fullPath}`);
        }
      }
      for (const sourcePath of toolSources) {
        const definitionPath = sourcePath.replace(/\/src\/.+$/, '/tool.yaml');
        const definition = resourceDocuments.get(definitionPath);
        const relativeSource = sourcePath.slice(sourcePath.indexOf('/src/') + 5);
        const artifact = definition?.artifact as { executor?: { type?: string; files?: Record<string, string> } } | undefined;
        if (artifact?.executor?.type !== 'script' || artifact.executor.files?.[relativeSource] === undefined)
          diagnostics.push(`Source de tool não declarado: ${sourcePath}`);
      }

      const eventFiles = await this.files(join(harnessPath, 'events'), harnessPath, /\.json$/i);
      for (const eventPath of eventFiles) HarnessEventV1Schema.parse(JSON.parse(await this.readDocument(join(harnessPath, eventPath))));
      const resourceCounts = Object.fromEntries(Object.entries(manifest.resources).map(([type, entries]) => [type, entries.length]));
      if (manifest.project.originId) diagnostics.push(`Proveniência declarada: ${manifest.project.originId}`);
      if (workspace.repositories.length > 64) diagnostics.push('workspace.yaml excede o limite de repositórios.');
      if (diagnostics.some((message) => /ausente|não declarado|divergente/.test(message))) {
        return {
          ...base,
          status: 'invalid',
          manifestVersion,
          originId: manifest.project.originId ?? null,
          resourceCounts,
          eventCount: eventFiles.length,
          diagnostics,
        };
      }
      return {
        ...base,
        status: 'pending_review',
        manifestVersion,
        originId: manifest.project.originId ?? null,
        resourceCounts,
        eventCount: eventFiles.length,
        diagnostics,
      };
    } catch (error) {
      return { ...base, status: 'invalid', diagnostics: [error instanceof Error ? error.message : String(error)] };
    }
  }

  private async readDocument(path: string): Promise<string> {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      if (!(await file.stat()).isFile()) throw new Error('O documento do Harness deve ser um arquivo regular.');
      return await file.readFile('utf8');
    } finally {
      await file.close();
    }
  }

  private parseYaml(source: string, label: string): unknown {
    const document = parseDocument(source, { prettyErrors: true, strict: true });
    if (document.errors.length) throw new Error(`${label}: ${document.errors.map((error) => error.message).join('; ')}`);
    return document.toJS({ maxAliasCount: 0 });
  }

  private async files(directory: string, root: string, accepted: RegExp): Promise<string[]> {
    const output: string[] = [];
    const visit = async (current: string): Promise<void> => {
      const stats = await lstat(current).catch((error: NodeJS.ErrnoException) => (error.code === 'ENOENT' ? null : Promise.reject(error)));
      if (!stats) return;
      if (stats.isSymbolicLink()) throw new Error('Links simbólicos não são aceitos nos diretórios do Harness.');
      if (!stats.isDirectory()) throw new Error('O diretório de recursos/eventos do Harness deve ser uma pasta.');
      for (const entry of await readdir(current, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) =>
        error.code === 'ENOENT' ? [] : Promise.reject(error),
      )) {
        const absolute = join(current, entry.name);
        const relative = absolute.slice(root.length + 1).replaceAll('\\', '/');
        if (entry.isSymbolicLink()) throw new Error(`Links simbólicos não são aceitos no Harness: ${relative}`);
        if (entry.isDirectory()) await visit(absolute);
        else if (entry.isFile() && accepted.test(entry.name)) output.push(relative);
      }
    };
    await visit(directory);
    return output.sort();
  }
}
