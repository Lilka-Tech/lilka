import { access, mkdir, readdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { DOTAGENTS_DIR, DOTAGENTS_LAYOUT, isValidDotAgentsSlug } from '@/server/shared/dotagents';
import {
  type DotAgentsToolDocument,
  type DotAgentsToolPackDocument,
  parseToolPackYaml,
  parseToolYaml,
  serializeToolPackYaml,
  serializeToolYaml,
} from '@/server/shared/dotagents/dotagents-tool.schema';
import { ProjectEntity } from '../../../projects/domain/entities/project.entity';
import type { ToolDefinition } from '../../domain/types/tool.types';
import { ToolRegistryAdapter } from '../../outbound/adapters/tool-registry.adapter';

export type DotAgentsToolScope = 'user' | 'project';

export interface ScopedDotAgentsTool {
  slug: string;
  packSlug: string | null;
  scope: DotAgentsToolScope;
  projectId: string | null;
  scopeRoot: string;
  relativePath: string;
  absolutePath: string;
  overridesGlobal: boolean;
  overriddenByProject: boolean;
  definition: Record<string, unknown>;
  sourceFiles?: Record<string, string>;
  yaml: string;
}

export interface ScopedDotAgentsToolPack {
  slug: string;
  scope: DotAgentsToolScope;
  projectId: string | null;
  scopeRoot: string;
  relativePath: string;
  absolutePath: string;
  definition: Record<string, unknown>;
  yaml: string;
}

export interface ScopedDotAgentsTools {
  tools: ScopedDotAgentsTool[];
  packs: ScopedDotAgentsToolPack[];
}

const YAML_FILE = /\.(?:yaml|yml)$/i;
const SOURCE_FILE = /\.(?:ts|mts|js|mjs|py|sh|md|json)$/i;

/** `_name.ts` files are shared helpers for every tool in the pack. */
function sourceFileBelongsTo(name: string, slug: string): boolean {
  return name.startsWith('_') || name === slug || name.startsWith(`${slug}.`) || name.startsWith(`${slug}-`);
}

/**
 * Shareable TypeScript mirror of a native tool: its parameter contract and the
 * function that executes it. Written next to the YAML in the user's `.agents`.
 */
export function nativeToolSource(tool: ToolDefinition): string {
  const parameters = JSON.stringify(tool.parametersSchema ?? { type: 'object', properties: {} }, null, 2);
  const description = tool.description.replace(/\s+/g, ' ').replace(/\*\//g, '* /').trim();
  const lines = [
    '/**',
    ` * Lilka native tool: ${tool.name}`,
    ` * ${description}`,
    ` * Group: ${tool.group}${tool.readOnly ? ' · read-only' : ''}`,
    ...(tool.executeIn ? [` * Executed in the ${tool.executeIn} runtime.`] : []),
    ' *',
    ' * Shareable mirror of the server-side implementation. Keep parameters in sync with the YAML manifest.',
    ' */',
    `export const parameters = ${parameters} as const;`,
    '',
  ];
  lines.push(`export const execute = ${tool.execute!.toString()};`, '');
  return lines.join('\n');
}

/** Filesystem source of truth for `.agents/tools` in the user and project scopes. */
@Injectable()
export class DotAgentsToolFilesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly registry: ToolRegistryAdapter,
  ) {}

  async list(projectId: string | null): Promise<ScopedDotAgentsTools> {
    const userRoot = this.userRoot();
    const projectRoot = await this.projectRoot(projectId);
    const user = await this.scan(userRoot, 'user', null);
    const project = projectRoot ? await this.scan(projectRoot, 'project', projectId) : { tools: [], packs: [] };
    const userKeys = new Set(user.tools.map((tool) => this.key(tool.packSlug, tool.slug)));
    const projectKeys = new Set(project.tools.map((tool) => this.key(tool.packSlug, tool.slug)));
    const tools = [...user.tools, ...project.tools].map((tool) => ({
      ...tool,
      overridesGlobal: tool.scope === 'project' && userKeys.has(this.key(tool.packSlug, tool.slug)),
      overriddenByProject: tool.scope === 'user' && projectKeys.has(this.key(tool.packSlug, tool.slug)),
    }));
    return { tools, packs: [...user.packs, ...project.packs] };
  }

  async saveTool(input: {
    scope: DotAgentsToolScope;
    projectId: string | null;
    packSlug: string | null;
    slug: string;
    definition: Record<string, unknown>;
    sourceFiles?: Record<string, string>;
    removeSourceFiles?: string[];
  }): Promise<ScopedDotAgentsTool> {
    this.assertSlug(input.slug, 'tool');
    if (input.packSlug) this.assertSlug(input.packSlug, 'pack');
    const root = await this.rootFor(input.scope, input.projectId);
    const toolsDirectory = join(root, DOTAGENTS_LAYOUT.toolsDir);
    const directory = input.packSlug ? join(toolsDirectory, input.packSlug) : toolsDirectory;
    await mkdir(directory, { recursive: true });
    if (input.packSlug) await this.ensurePack(directory, input.packSlug);

    const parsed = parseToolYaml(
      serializeToolYaml({
        ...(input.definition as DotAgentsToolDocument),
        schema: 1,
        name: String(input.definition.name ?? input.slug),
        description: String(input.definition.description ?? `Tool ${input.slug}`),
        ...(input.packSlug ? { pack: input.packSlug } : {}),
      }),
    );
    const absolutePath = join(directory, `${input.slug}.yaml`);
    await this.writeAtomically(absolutePath, serializeToolYaml(parsed));
    await this.writeSourceFiles(directory, input.slug, input.sourceFiles, input.removeSourceFiles);
    return {
      slug: input.slug,
      packSlug: input.packSlug,
      scope: input.scope,
      projectId: input.scope === 'project' ? input.projectId : null,
      scopeRoot: root,
      relativePath: join(DOTAGENTS_DIR, DOTAGENTS_LAYOUT.toolsDir, input.packSlug ?? '', `${input.slug}.yaml`),
      absolutePath,
      overridesGlobal: false,
      overriddenByProject: false,
      definition: parsed as unknown as Record<string, unknown>,
      yaml: await readFile(absolutePath, 'utf8'),
      ...(input.sourceFiles ? { sourceFiles: input.sourceFiles } : {}),
    };
  }

  /** Source files belong to the tool whose slug prefixes their names. */
  private assertSourceFileName(name: string, slug?: string): void {
    if (basename(name) !== name || !SOURCE_FILE.test(name) || (slug && !sourceFileBelongsTo(name, slug)))
      throw new BadRequestException(`INVALID_SOURCE_FILE:${name}`);
  }

  private async writeSourceFiles(directory: string, slug: string, sourceFiles?: Record<string, string>, removeSourceFiles?: string[]): Promise<void> {
    for (const [name, content] of Object.entries(sourceFiles ?? {})) {
      this.assertSourceFileName(name, slug);
      await this.writeAtomically(join(directory, name), content);
    }
    for (const name of removeSourceFiles ?? []) {
      this.assertSourceFileName(name);
      await unlink(join(directory, name)).catch(() => undefined);
    }
  }

  async deleteTool(input: { scope: DotAgentsToolScope; projectId: string | null; packSlug: string | null; slug: string }): Promise<void> {
    this.assertSlug(input.slug, 'tool');
    const root = await this.rootFor(input.scope, input.projectId);
    const directory = input.packSlug ? join(root, DOTAGENTS_LAYOUT.toolsDir, input.packSlug) : join(root, DOTAGENTS_LAYOUT.toolsDir);
    const path = join(directory, `${input.slug}.yaml`);
    await unlink(path).catch(() => {
      throw new NotFoundException(`TOOL_NOT_FOUND:${input.slug}`);
    });
    // The YAML owns its sibling sources; leaving them behind would surface as
    // orphans when the same slug is seeded into another pack.
    for (const name of await readdir(directory).catch(() => [] as string[])) {
      if (SOURCE_FILE.test(name) && sourceFileBelongsTo(name, input.slug)) await unlink(join(directory, name)).catch(() => undefined);
    }
  }

  async savePack(input: {
    scope: DotAgentsToolScope;
    projectId: string | null;
    slug: string;
    definition: Record<string, unknown>;
  }): Promise<ScopedDotAgentsToolPack> {
    this.assertSlug(input.slug, 'pack');
    const root = await this.rootFor(input.scope, input.projectId);
    const directory = join(root, DOTAGENTS_LAYOUT.toolsDir, input.slug);
    await mkdir(directory, { recursive: true });
    const parsed = parseToolPackYaml(
      serializeToolPackYaml({
        ...(input.definition as DotAgentsToolPackDocument),
        schema: 1,
        name: String(input.definition.name ?? input.slug),
        slug: input.slug,
      }),
    );
    const absolutePath = join(directory, DOTAGENTS_LAYOUT.toolPackFile);
    await this.writeAtomically(absolutePath, serializeToolPackYaml(parsed));
    return {
      slug: input.slug,
      scope: input.scope,
      projectId: input.scope === 'project' ? input.projectId : null,
      scopeRoot: root,
      relativePath: join(DOTAGENTS_DIR, DOTAGENTS_LAYOUT.toolsDir, input.slug, DOTAGENTS_LAYOUT.toolPackFile),
      absolutePath,
      definition: parsed as unknown as Record<string, unknown>,
      yaml: await readFile(absolutePath, 'utf8'),
    };
  }

  async deletePack(input: { scope: DotAgentsToolScope; projectId: string | null; slug: string }): Promise<void> {
    this.assertSlug(input.slug, 'pack');
    const root = await this.rootFor(input.scope, input.projectId);
    await rm(join(root, DOTAGENTS_LAYOUT.toolsDir, input.slug), { recursive: true, force: false }).catch(() => {
      throw new NotFoundException(`PACK_NOT_FOUND:${input.slug}`);
    });
  }

  async listOfficialPacks(_projectId: string | null): Promise<Array<{ slug: string; name: string; description: string; installedInUser: boolean }>> {
    const userRoot = this.userRoot();
    const installed = new Set((await this.scan(userRoot, 'user', null)).packs.map((pack) => pack.slug));
    return this.registryGroups().map(({ group, tools }) => ({
      slug: group,
      name: group,
      description: `${tools.length} built-in ${group} tools`,
      installedInUser: installed.has(group),
    }));
  }

  async installOfficialPack(input: { packSlug: string; scope: DotAgentsToolScope; projectId: string | null }): Promise<{ installed: boolean }> {
    const entry = this.registryGroups().find(({ group }) => group === input.packSlug);
    if (!entry) throw new NotFoundException(`PACK_NOT_FOUND:${input.packSlug}`);
    const root = await this.rootFor(input.scope, input.projectId);
    const total = await this.writeDefaultPack(root, entry.group, entry.tools, true);
    return { installed: total > 0 };
  }

  async restoreDefaults(): Promise<{ totalTools: number }> {
    const root = this.userRoot();
    let total = 0;
    for (const { group, tools } of this.registryGroups()) total += await this.writeDefaultPack(root, group, tools, false);
    return { totalTools: total };
  }

  private registryGroups(): Array<{ group: string; tools: ToolDefinition[] }> {
    const groups = new Map<string, ToolDefinition[]>();
    for (const tool of this.registry.values()) {
      if (tool.persist === false || !tool.group || tool.dotAgentsManaged) continue;
      groups.set(tool.group, [...(groups.get(tool.group) ?? []), tool]);
    }
    return [...groups.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([group, tools]) => ({ group, tools }));
  }

  private async writeDefaultPack(root: string, group: string, tools: ToolDefinition[], overwriteExisting: boolean): Promise<number> {
    const directory = join(root, DOTAGENTS_LAYOUT.toolsDir, group);
    await mkdir(directory, { recursive: true });
    await this.ensurePackManifest(directory, group, tools.length, overwriteExisting);
    let written = 0;
    for (const tool of tools) {
      if (await this.writeToolFiles(directory, group, tool, overwriteExisting)) written += 1;
    }
    return written;
  }

  private async ensurePackManifest(directory: string, group: string, toolCount: number, overwriteExisting: boolean): Promise<void> {
    const packPath = join(directory, DOTAGENTS_LAYOUT.toolPackFile);
    if (!overwriteExisting && (await this.exists(packPath))) return;
    const pack = parseToolPackYaml(
      serializeToolPackYaml({
        schema: 1,
        name: group,
        slug: group,
        description: `${toolCount} built-in ${group} tools`,
        icon: 'wrench',
        version: '1.0.0',
        tags: [],
        enabled: true,
        status: 'ready',
      }),
    );
    await this.writeAtomically(packPath, serializeToolPackYaml(pack));
  }

  /** Writes the YAML manifest and, when it exists, the TS mirror. Returns whether the YAML was written. */
  private async writeToolFiles(directory: string, group: string, tool: ToolDefinition, overwriteExisting: boolean): Promise<boolean> {
    const parametersSchema = tool.parametersSchema ?? { type: 'object', properties: {} };
    const path = join(directory, `${tool.name}.yaml`);
    let written = false;
    if (overwriteExisting || !(await this.exists(path))) {
      const document = parseToolYaml(
        serializeToolYaml({
          schema: 1,
          kind: 'builtin',
          name: tool.name,
          description: tool.description,
          handler: tool.name,
          pack: group,
          enabled: true,
          tags: [],
          version: '1.0.0',
          requires_approval: false,
          status: 'ready',
          input_schema: parametersSchema,
          parameters: parametersSchema,
        }),
      );
      await this.writeAtomically(path, serializeToolYaml(document));
      written = true;
    }
    // The executable function is mirrored next to the YAML so the tool code is
    // shareable between projects. Tools without an inline executor stay
    // YAML-only instead of shipping a stub that only throws.
    if (!tool.execute) return written;
    const sourcePath = join(directory, `${tool.name}.ts`);
    if (overwriteExisting || !(await this.exists(sourcePath))) await this.writeAtomically(sourcePath, nativeToolSource(tool));
    return written;
  }

  private exists(path: string): Promise<boolean> {
    return access(path)
      .then(() => true)
      .catch(() => false);
  }

  private async scan(root: string, scope: DotAgentsToolScope, projectId: string | null): Promise<ScopedDotAgentsTools> {
    const toolsDirectory = join(root, DOTAGENTS_LAYOUT.toolsDir);
    const entries = await readdir(toolsDirectory, { withFileTypes: true }).catch(() => []);
    const tools: ScopedDotAgentsTool[] = [];
    const packs: ScopedDotAgentsToolPack[] = [];
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (entry.name.startsWith('.') || entry.name === DOTAGENTS_LAYOUT.toolsDir) continue;
      const absolutePath = join(toolsDirectory, entry.name);
      if (entry.isDirectory()) {
        const packPath = join(absolutePath, DOTAGENTS_LAYOUT.toolPackFile);
        const packYaml = await readFile(packPath, 'utf8').catch(() => null);
        if (packYaml) {
          const definition = parseToolPackYaml(packYaml);
          packs.push({
            slug: definition.slug ?? entry.name,
            scope,
            projectId,
            scopeRoot: root,
            relativePath: join(DOTAGENTS_DIR, DOTAGENTS_LAYOUT.toolsDir, entry.name, DOTAGENTS_LAYOUT.toolPackFile),
            absolutePath: packPath,
            definition: definition as unknown as Record<string, unknown>,
            yaml: packYaml,
          });
        }
        for (const file of await readdir(absolutePath, { withFileTypes: true }).catch(() => [])) {
          if (!file.isFile() || !YAML_FILE.test(file.name) || file.name === DOTAGENTS_LAYOUT.toolPackFile) continue;
          const tool = await this.readTool(join(absolutePath, file.name), root, scope, projectId, entry.name);
          if (tool) tools.push(tool);
        }
        continue;
      }
      if (!entry.isFile() || !YAML_FILE.test(entry.name)) continue;
      const tool = await this.readTool(absolutePath, root, scope, projectId, null);
      if (tool) tools.push(tool);
    }
    return { tools, packs };
  }

  private async readTool(
    absolutePath: string,
    root: string,
    scope: DotAgentsToolScope,
    projectId: string | null,
    packSlug: string | null,
  ): Promise<ScopedDotAgentsTool | null> {
    const yaml = await readFile(absolutePath, 'utf8').catch(() => null);
    if (!yaml) return null;
    const parsed = parseToolYaml(yaml);
    const slug = basename(absolutePath).replace(YAML_FILE, '');
    const sourceFiles = await this.readSourceFiles(dirname(absolutePath), slug);
    return {
      slug,
      packSlug: packSlug ?? parsed.pack ?? null,
      scope,
      projectId,
      scopeRoot: root,
      relativePath: join(DOTAGENTS_DIR, DOTAGENTS_LAYOUT.toolsDir, packSlug ?? '', basename(absolutePath)),
      absolutePath,
      overridesGlobal: false,
      overriddenByProject: false,
      definition: parsed as unknown as Record<string, unknown>,
      ...(sourceFiles ? { sourceFiles } : {}),
      yaml,
    };
  }

  /**
   * Sibling implementation files (e.g. the TS function behind a tool) shown next
   * to the YAML. Only files owned by this tool are returned: `{slug}.ts`,
   * `{slug}.test.ts`, `{slug}-helper.py`, ... so tools sharing a pack directory
   * never display each other's code.
   */
  private async readSourceFiles(directory: string, slug: string): Promise<Record<string, string> | undefined> {
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
    const files: Record<string, string> = {};
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (!entry.isFile() || !SOURCE_FILE.test(entry.name) || !sourceFileBelongsTo(entry.name, slug)) continue;
      const content = await readFile(join(directory, entry.name), 'utf8').catch(() => null);
      if (content !== null) files[entry.name] = content;
    }
    return Object.keys(files).length > 0 ? files : undefined;
  }

  private async ensurePack(directory: string, slug: string): Promise<void> {
    const path = join(directory, DOTAGENTS_LAYOUT.toolPackFile);
    if (
      await access(path)
        .then(() => true)
        .catch(() => false)
    )
      return;
    const pack = parseToolPackYaml(
      serializeToolPackYaml({ schema: 1, name: slug, slug, description: '', icon: 'wrench', version: '1.0.0', tags: [], enabled: true, status: 'ready' }),
    );
    await this.writeAtomically(path, serializeToolPackYaml(pack));
  }

  private async rootFor(scope: DotAgentsToolScope, projectId: string | null): Promise<string> {
    if (scope === 'user') return this.userRoot();
    const root = await this.projectRoot(projectId);
    if (!root) throw new BadRequestException('PROJECT_ROOT_REQUIRED');
    return root;
  }

  private userRoot(): string {
    const override = process.env.LILKA_AGENTS_HOME?.trim();
    return override || join(homedir(), DOTAGENTS_DIR);
  }

  private async projectRoot(projectId: string | null): Promise<string | null> {
    const localFolderPath = await this.projectWorkspaceRoot(projectId);
    return localFolderPath ? join(localFolderPath, DOTAGENTS_DIR) : null;
  }

  /** Active project's workspace folder, or null when the project has none. */
  async projectWorkspaceRoot(projectId: string | null): Promise<string | null> {
    if (!projectId) return null;
    const project = await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: projectId as never });
    return project?.localFolderPath?.trim() || null;
  }

  private async writeAtomically(path: string, content: string): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.tmp-${process.pid}-${Date.now()}`;
    await writeFile(temporary, content, 'utf8');
    await rename(temporary, path);
  }

  private key(packSlug: string | null, slug: string): string {
    return `${packSlug ?? '_'}:${slug}`;
  }

  private assertSlug(value: string, label: string): void {
    // Tool and pack identities are snake_case by convention (file_read,
    // code_mode); the DotAgents slug rule is validated on the hyphenated form.
    if (!isValidDotAgentsSlug(value) && !isValidDotAgentsSlug(value.replaceAll('_', '-')))
      throw new BadRequestException(`INVALID_${label.toUpperCase()}_SLUG:${value}`);
  }
}
