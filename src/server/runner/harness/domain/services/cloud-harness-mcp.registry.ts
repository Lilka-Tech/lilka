import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { parseDocument } from 'yaml';
import {
  CloudHarnessMcpDocumentSchema,
  type CloudHarnessMcpDocument,
  type CloudHarnessMcpRegistrySnapshot,
} from '../types/cloud-harness-mcp.types';

type HarnessFileMap = Map<string, Buffer>;

type ManifestResources = {
  mcp?: Array<{ id: string; path: string }>;
  agent?: Array<{ id: string; path: string }>;
};

@Injectable()
export class CloudHarnessMcpRegistry {
  async loadFromWorkspace(workspaceRef: string): Promise<CloudHarnessMcpRegistrySnapshot> {
    const root = join(workspaceRef, 'root');
    const files = await this.readHarnessTree(root);
    return this.loadFromFiles(files);
  }

  loadFromFiles(files: HarnessFileMap): CloudHarnessMcpRegistrySnapshot {
    const manifest = this.readYaml(files, 'manifest.yaml');
    const resources = (manifest.resources ?? {}) as ManifestResources;
    const mcps = new Map<string, CloudHarnessMcpDocument>();
    for (const entry of resources.mcp ?? []) {
      const document = CloudHarnessMcpDocumentSchema.parse(this.readYaml(files, entry.path));
      mcps.set(document.ref, document);
    }
    const agentMcpRefs = new Map<string, string[]>();
    for (const entry of resources.agent ?? []) {
      const document = this.readYaml(files, entry.path);
      const ref = typeof document.ref === 'string' ? document.ref : undefined;
      if (!ref) continue;
      const mcpRefs = Array.isArray(document.mcpRefs) ? document.mcpRefs.filter((item): item is string => typeof item === 'string') : [];
      agentMcpRefs.set(ref, [...mcpRefs].sort());
    }
    return { mcps, agentMcpRefs };
  }

  private async readHarnessTree(root: string, prefix = ''): Promise<HarnessFileMap> {
    const files: HarnessFileMap = new Map();
    const directory = prefix ? join(root, prefix) : root;
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        for (const [path, body] of await this.readHarnessTree(root, relative)) files.set(path, body);
        continue;
      }
      if (entry.isFile()) files.set(relative.replace(/\\/g, '/'), await readFile(join(root, relative)));
    }
    return files;
  }

  private readYaml(files: HarnessFileMap, path: string): Record<string, unknown> {
    const body = files.get(path);
    if (!body) throw new Error(`Harness bundle resource is missing: ${path}`);
    const document = parseDocument(body.toString('utf8'), { prettyErrors: true, strict: true });
    if (document.errors.length) throw new Error(`${path}: ${document.errors.map((error) => error.message).join('; ')}`);
    const value = document.toJS({ maxAliasCount: 0 });
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${path} must be an object`);
    return value as Record<string, unknown>;
  }
}
