import { access, copyFile, mkdir, readdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import {
  cleanDotAgentsModelsConfig,
  DOTAGENTS_DIR,
  DOTAGENTS_LAYOUT,
  DOTAGENTS_MODEL_SLOT_CAPABILITY,
  DOTAGENTS_MODEL_SLOTS,
  DotAgentsSdkSyncService,
  importDotAgentsModule,
  isProjectDotAgentsSourceTrusted,
  isValidDotAgentsSlug,
  parseDotAgentsBackendEntry,
  parseStaticDotAgentsToolMetadata,
  patchDotAgentsModelsInSource,
  recordTrustedDotAgentsDigest,
} from '@/server/shared/dotagents';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { type AnyDefinedTool, type DefinedToolPack, type DotAgentsModelsConfig, isDefinedTool, isDefinedToolPack } from '@/shared/dotagents-sdk';
import { modelHasCapability } from '@/shared/models/model-capabilities';
import { ProjectEntity } from '../../../projects/domain/entities/project.entity';
import type { ToolDefinition } from '../../domain/types/tool.types';
import { ToolRegistryAdapter } from '../../outbound/adapters/tool-registry.adapter';

export type DotAgentsToolScope = 'user' | 'project';
export type DotAgentsToolLinkKind = 'reexport' | 'extended' | 'local';

export interface ScopedDotAgentsTool {
  slug: string;
  packSlug: string;
  scope: DotAgentsToolScope;
  projectId: string | null;
  scopeRoot: string;
  relativePath: string;
  absolutePath: string;
  overridesGlobal: boolean;
  overriddenByProject: boolean;
  linkKind: DotAgentsToolLinkKind;
  linkedFrom: string | null;
  definition: Record<string, unknown>;
  source: string;
  sourceFiles?: Record<string, string>;
}

export interface ScopedDotAgentsToolPack {
  slug: string;
  scope: DotAgentsToolScope;
  projectId: string | null;
  scopeRoot: string;
  relativePath: string;
  absolutePath: string;
  definition: Record<string, unknown>;
  source: string;
}

export interface ScopedDotAgentsTools {
  tools: ScopedDotAgentsTool[];
  packs: ScopedDotAgentsToolPack[];
}

const TS_FILE = /\.(?:ts|mts)$/i;
const TEST_OR_TYPE_FILE = /(?:\.test|\.spec|\.d)\.(?:ts|mts)$/i;
const AUX_SOURCE_FILE = /\.(?:ts|mts|js|mjs|md|json)$/i;
const REEXPORT_PATTERN = /export\s+(?:\{\s*default(?:\s+as\s+\w+)?\s*\}|\*)\s+from\s+['"](@agents\/tools\/[^'"]+)['"]/;
const EXTEND_IMPORT_PATTERN = /from\s+['"](@agents\/tools\/[^'"]+)['"]/;

/**
 * Clones the reference tools catalog from `~/.agents/tools/` physically into a
 * project's `{projectAgentsRoot}/tools/` directory so `./.agents/tools/` is
 * 100% self-contained and portable across other harnesses beyond Lilka.
 */
export async function cloneGlobalToolsDirectory(
  userAgentsRoot: string,
  projectAgentsRoot: string,
  options: { overwriteExisting?: boolean } = {},
): Promise<{ packs: number; files: number }> {
  const sourceRoot = resolve(userAgentsRoot, DOTAGENTS_LAYOUT.toolsDir);
  const targetRoot = resolve(projectAgentsRoot, DOTAGENTS_LAYOUT.toolsDir);
  if (sourceRoot === targetRoot) return { packs: 0, files: 0 };

  const packEntries = await readdir(sourceRoot, { withFileTypes: true }).catch(() => []);
  let packs = 0;
  let files = 0;

  for (const entry of packEntries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const srcPackDir = join(sourceRoot, entry.name);
    const dstPackDir = join(targetRoot, entry.name);
    const copied = await copyPackFiles(srcPackDir, dstPackDir, Boolean(options.overwriteExisting));
    if (copied > 0) {
      packs += 1;
      files += copied;
    }
  }

  return { packs, files };
}

async function copyPackFiles(srcDir: string, dstDir: string, overwriteExisting: boolean): Promise<number> {
  const entries = await readdir(srcDir, { withFileTypes: true }).catch(() => []);
  let copied = 0;
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const srcPath = join(srcDir, entry.name);
    const dstPath = join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copied += await copyPackFiles(srcPath, dstPath, overwriteExisting);
      continue;
    }
    if (!entry.isFile() || !AUX_SOURCE_FILE.test(entry.name) || TEST_OR_TYPE_FILE.test(entry.name)) continue;
    if (!overwriteExisting) {
      const exists = await access(dstPath)
        .then(() => true)
        .catch(() => false);
      if (exists) continue;
    }
    await mkdir(dirname(dstPath), { recursive: true });
    await copyFile(srcPath, dstPath);
    copied += 1;
  }
  return copied;
}

/** `_name.ts` files are shared helpers for every tool in the pack. */
function sourceFileBelongsTo(name: string, slug: string): boolean {
  return name.startsWith('_') || name === `${slug}.ts` || name.startsWith(`${slug}.`) || name.startsWith(`${slug}-`);
}

function detectLinkMetadata(source: string): { linkKind: DotAgentsToolLinkKind; linkedFrom: string | null } {
  const reexport = REEXPORT_PATTERN.exec(source);
  if (reexport) return { linkKind: 'reexport', linkedFrom: reexport[1] };
  const imported = EXTEND_IMPORT_PATTERN.exec(source);
  if (imported) return { linkKind: 'extended', linkedFrom: imported[1] };
  return { linkKind: 'local', linkedFrom: null };
}

function serializeToolMetadata(tool: AnyDefinedTool, packSlug: string): Record<string, unknown> {
  return {
    name: tool.name,
    description: tool.description,
    pack: packSlug,
    version: tool.version,
    tags: [...tool.tags],
    readOnly: tool.readOnly,
    requiresApproval: tool.requiresApproval,
    directExpose: tool.directExpose,
    runtime: tool.runtime,
    ...(tool.timeoutMs !== undefined ? { timeoutMs: tool.timeoutMs } : {}),
    ...(tool.maxOutputBytes !== undefined ? { maxOutputBytes: tool.maxOutputBytes } : {}),
    ...(tool.env.length > 0 ? { env: [...tool.env] } : {}),
    capabilities: [...tool.capabilities],
    ...(tool.models ? { models: { ...tool.models } } : {}),
    parameters: tool.parametersJsonSchema,
  };
}

function serializePackMetadata(pack: DefinedToolPack, slug: string): Record<string, unknown> {
  return {
    name: pack.name,
    slug,
    description: pack.description,
    version: pack.version,
    icon: pack.icon,
    tags: [...pack.tags],
    ...(pack.models ? { models: { ...pack.models } } : {}),
    toolNames: pack.tools.map((tool) => tool.name),
  };
}

/**
 * Generates a clean TypeScript `defineTool(...)` mirror for a native tool when
 * restoring default packs.
 */
export function nativeToolSource(tool: ToolDefinition): string {
  const description = JSON.stringify(tool.description);
  const name = JSON.stringify(tool.name);
  const pack = JSON.stringify(tool.group);
  return `import { defineTool, z } from '@dotagents/sdk';

/**
 * Mirror descriptor for Lilka's built-in host tool ${name}.
 * The live implementation is provided natively by the Lilka host runtime.
 */
export default defineTool({
  name: ${name},
  description: ${description},
  pack: ${pack},
  readOnly: ${Boolean(tool.readOnly)},
  runtime: 'in-process',
  input: z.record(z.string(), z.unknown()),
  async execute(_input, ctx) {
    ctx.log.warn('Mirror descriptor invoked without native host tool binding', { tool: ${name}, actor: ctx.actor.name });
    throw new Error(\`NATIVE_HOST_TOOL_ONLY: \${${name}} is executed natively by the Lilka host runtime.\`);
  },
});
`;
}

/**
 * TS-first filesystem source of truth for `.agents/tools/` in both the global
 * user catalog (`~/.agents/tools/`) and project workspaces (`{project}/.agents/tools/`).
 * Legacy YAML manifests are intentionally not loaded.
 */
@Injectable()
export class DotAgentsToolFilesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly registry: ToolRegistryAdapter,
    @Optional() private readonly sdkSync?: DotAgentsSdkSyncService,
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

  /** Lists all tools and packs in the global `~/.agents/tools/` catalog. */
  async listGlobalCatalog(): Promise<ScopedDotAgentsTools> {
    return this.scan(this.userRoot(), 'user', null);
  }

  /** Lists only the tools and packs explicitly linked or authored in a project's `.agents/tools/`. */
  async listProjectTools(projectId: string): Promise<ScopedDotAgentsTools> {
    const projectRoot = await this.projectRoot(projectId);
    if (!projectRoot) return { tools: [], packs: [] };
    return this.scan(projectRoot, 'project', projectId);
  }

  /**
   * Clones a reference tool from `~/.agents/tools/{pack}/{slug}.ts` (along with
   * its helper files and pack index when absent) physically into
   * `{project}/.agents/tools/{localPack}/{localSlug}.ts` so the project's
   * `.agents/tools/` remains self-contained and portable for other harnesses.
   */
  async linkGlobalTool(input: {
    projectId: string;
    globalPackSlug: string;
    globalToolSlug: string;
    localSlug?: string;
    localPackSlug?: string;
  }): Promise<ScopedDotAgentsTool> {
    this.assertSlug(input.globalToolSlug, 'tool');
    this.assertGroupSlug(input.globalPackSlug);
    const localSlug = input.localSlug?.trim() || input.globalToolSlug;
    this.assertSlug(localSlug, 'tool');
    const localPackSlug = (input.localPackSlug?.trim() || input.globalPackSlug).trim();
    this.assertGroupSlug(localPackSlug);

    const globalPackDir = join(this.userRoot(), DOTAGENTS_LAYOUT.toolsDir, input.globalPackSlug);
    const globalPath = join(globalPackDir, `${input.globalToolSlug}.ts`);
    if (!(await this.exists(globalPath))) {
      throw new NotFoundException(`GLOBAL_TOOL_NOT_FOUND:${input.globalPackSlug}/${input.globalToolSlug}`);
    }

    const source = await readFile(globalPath, 'utf8');
    const extraFiles = await this.readSourceFiles(globalPackDir, input.globalToolSlug);
    if (extraFiles) {
      delete extraFiles[`${input.globalToolSlug}.ts`];
    }

    const projectRoot = await this.rootFor('project', input.projectId);
    const localPackDir = join(projectRoot, DOTAGENTS_LAYOUT.toolsDir, localPackSlug);
    const globalIndexPath = join(globalPackDir, 'index.ts');
    const localIndexPath = join(localPackDir, 'index.ts');
    if ((await this.exists(globalIndexPath)) && !(await this.exists(localIndexPath))) {
      const indexSource = await readFile(globalIndexPath, 'utf8');
      await this.writeAtomically(localIndexPath, indexSource);
    }

    return this.saveToolSource({
      scope: 'project',
      projectId: input.projectId,
      packSlug: localPackSlug,
      slug: localSlug,
      source,
      extraFiles,
    });
  }

  /**
   * Clones an entire reference tool pack from `~/.agents/tools/{packSlug}/`
   * physically into `{project}/.agents/tools/{packSlug}/` (copying `index.ts`,
   * every tool module, and all helper files) so `./.agents/tools/` is fully
   * standalone and usable by external harnesses.
   */
  async linkGlobalPack(input: { projectId: string; packSlug: string }): Promise<ScopedDotAgentsToolPack> {
    this.assertSlug(input.packSlug, 'pack');
    const globalPackDir = join(this.userRoot(), DOTAGENTS_LAYOUT.toolsDir, input.packSlug);
    const globalPackIndex = join(globalPackDir, 'index.ts');
    if (!(await this.exists(globalPackIndex))) {
      throw new NotFoundException(`GLOBAL_TOOL_PACK_NOT_FOUND:${input.packSlug}`);
    }
    const projectRoot = await this.rootFor('project', input.projectId);
    await this.sdkSync?.syncUserSdk(this.userRoot());
    await this.sdkSync?.cleanupLegacyAgentsSdkArtifacts(projectRoot);
    const targetPackDir = join(projectRoot, DOTAGENTS_LAYOUT.toolsDir, input.packSlug);
    await copyPackFiles(globalPackDir, targetPackDir, true);
    const inspected = await this.readPack(join(targetPackDir, 'index.ts'), projectRoot, 'project', input.projectId, input.packSlug);
    if (!inspected) {
      throw new BadRequestException(`INVALID_DOTAGENTS_TOOL_PACK:${input.packSlug}/index.ts must export default defineToolPack(...)`);
    }
    return inspected;
  }

  /**
   * Patches `models: { ... }` inside a DotAgents tool (`{slug}.ts`) or tool
   * pack (`index.ts`) after verifying every selected catalog model supports the
   * slot's required capability.
   */
  async updateToolModels(input: {
    scope: DotAgentsToolScope;
    projectId: string | null;
    packSlug: string;
    toolSlug?: string | null;
    models: DotAgentsModelsConfig;
  }): Promise<{ updated: boolean }> {
    this.assertGroupSlug(input.packSlug);
    const root = await this.rootFor(input.scope, input.projectId);
    const cleaned = cleanDotAgentsModelsConfig(input.models);
    if (cleaned) {
      await this.assertValidToolModels(cleaned);
    }

    if (input.toolSlug?.trim()) {
      const slug = input.toolSlug.trim();
      this.assertSlug(slug, 'tool');
      const absolutePath = join(root, DOTAGENTS_LAYOUT.toolsDir, input.packSlug, `${slug}.ts`);
      const source = await readFile(absolutePath, 'utf8').catch(() => null);
      if (!source) throw new NotFoundException(`TOOL_NOT_FOUND:${input.packSlug}/${slug}`);
      const nextSource = patchDotAgentsModelsInSource(source, 'defineTool', cleaned);
      if (!nextSource) throw new BadRequestException(`TOOL_MODELS_NOT_PATCHABLE:${input.packSlug}/${slug}`);
      await this.saveToolSource({
        scope: input.scope,
        projectId: input.projectId,
        packSlug: input.packSlug,
        slug,
        source: nextSource,
      });
      return { updated: true };
    }

    const indexPath = join(root, DOTAGENTS_LAYOUT.toolsDir, input.packSlug, 'index.ts');
    const source = await readFile(indexPath, 'utf8').catch(() => null);
    if (!source) {
      const generated = `import { defineToolPack } from '@dotagents/sdk';\n\nexport default defineToolPack({\n  name: ${JSON.stringify(input.packSlug)},\n  description: '',\n  tools: [],\n});\n`;
      const patched = patchDotAgentsModelsInSource(generated, 'defineToolPack', cleaned) ?? generated;
      await this.savePackSource({
        scope: input.scope,
        projectId: input.projectId,
        slug: input.packSlug,
        source: patched,
      });
      return { updated: true };
    }
    const nextSource = patchDotAgentsModelsInSource(source, 'defineToolPack', cleaned);
    if (!nextSource) throw new BadRequestException(`TOOL_PACK_MODELS_NOT_PATCHABLE:${input.packSlug}`);
    await this.savePackSource({
      scope: input.scope,
      projectId: input.projectId,
      slug: input.packSlug,
      source: nextSource,
    });
    return { updated: true };
  }

  private async assertValidToolModels(models: DotAgentsModelsConfig): Promise<void> {
    if (!this.dataSource) return;
    const repo = this.dataSource.getRepository(ModelEntity);
    for (const slot of DOTAGENTS_MODEL_SLOTS) {
      const ref = models[slot]?.trim();
      if (!ref || ref === 'disabled') continue;
      const requirement = DOTAGENTS_MODEL_SLOT_CAPABILITY[slot];
      const parsed = parseDotAgentsBackendEntry(ref);
      const modelName = parsed.kind === 'model' ? parsed.model : ref;
      const providerHint = parsed.kind === 'model' ? parsed.provider : 'default';
      const candidates = await repo.find({ where: { name: modelName }, relations: { provider: true } }).catch(() => []);
      const matched =
        candidates.find((item) => item.provider && (providerHint === 'default' || item.provider.name.toLowerCase() === providerHint.toLowerCase())) ??
        candidates[0];
      if (matched && !modelHasCapability(matched, requirement.capability)) {
        throw new BadRequestException(
          `${requirement.label} exige um modelo com a capacidade "${requirement.capability}". O modelo "${ref}" não possui essa capacidade no catálogo.`,
        );
      }
    }
  }

  /**
   * Clones all reference tool packs from `~/.agents/tools/` into the active
   * project's `.agents/tools/` directory.
   */
  async cloneAllGlobalToolsToProject(input: { projectId: string; overwriteExisting?: boolean }): Promise<{ packs: number; files: number }> {
    const projectRoot = await this.rootFor('project', input.projectId);
    await this.sdkSync?.syncUserSdk(this.userRoot());
    await this.sdkSync?.cleanupLegacyAgentsSdkArtifacts(projectRoot);
    return cloneGlobalToolsDirectory(this.userRoot(), projectRoot, { overwriteExisting: input.overwriteExisting });
  }

  /**
   * Validates and writes a self-contained TS tool (`defineTool(...)` or re-export)
   * atomically to `.agents/tools/`.
   */
  async saveToolSource(input: {
    scope: DotAgentsToolScope;
    projectId: string | null;
    packSlug: string;
    slug: string;
    source: string;
    extraFiles?: Record<string, string>;
    removeSourceFiles?: string[];
  }): Promise<ScopedDotAgentsTool> {
    this.assertSlug(input.slug, 'tool');
    this.assertGroupSlug(input.packSlug);
    const root = await this.rootFor(input.scope, input.projectId);
    if (input.scope === 'project') {
      await this.sdkSync?.syncUserSdk(this.userRoot());
      await this.sdkSync?.cleanupLegacyAgentsSdkArtifacts(root);
    } else {
      await this.sdkSync?.syncUserSdk(root);
    }

    const directory = join(root, DOTAGENTS_LAYOUT.toolsDir, input.packSlug);
    await mkdir(directory, { recursive: true });
    await this.writeSourceFiles(directory, input.slug, input.extraFiles, input.removeSourceFiles);
    if (input.scope === 'project' && input.projectId) {
      await recordTrustedDotAgentsDigest(input.projectId, join(DOTAGENTS_DIR, DOTAGENTS_LAYOUT.toolsDir, input.packSlug, `${input.slug}.ts`), input.source);
    }

    const absolutePath = join(directory, `${input.slug}.ts`);
    const previous = await readFile(absolutePath, 'utf8').catch(() => null);
    await this.writeAtomically(absolutePath, input.source);

    try {
      const inspected = await this.readTool(absolutePath, root, input.scope, input.projectId, input.packSlug);
      if (!inspected) {
        throw new BadRequestException(`INVALID_DOTAGENTS_TOOL_MODULE:${input.slug}.ts must export default defineTool(...)`);
      }
      return inspected;
    } catch (error) {
      if (previous !== null) await this.writeAtomically(absolutePath, previous);
      else await unlink(absolutePath).catch(() => undefined);
      throw error instanceof BadRequestException
        ? error
        : new BadRequestException(`INVALID_DOTAGENTS_TOOL_MODULE:${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async savePackSource(input: { scope: DotAgentsToolScope; projectId: string | null; slug: string; source: string }): Promise<ScopedDotAgentsToolPack> {
    this.assertSlug(input.slug, 'pack');
    const root = await this.rootFor(input.scope, input.projectId);
    if (input.scope === 'project') {
      await this.sdkSync?.syncUserSdk(this.userRoot());
      await this.sdkSync?.cleanupLegacyAgentsSdkArtifacts(root);
    } else {
      await this.sdkSync?.syncUserSdk(root);
    }
    const directory = join(root, DOTAGENTS_LAYOUT.toolsDir, input.slug);
    await mkdir(directory, { recursive: true });
    const absolutePath = join(directory, 'index.ts');
    const previous = await readFile(absolutePath, 'utf8').catch(() => null);
    await this.writeAtomically(absolutePath, input.source);

    try {
      const inspected = await this.readPack(absolutePath, root, input.scope, input.projectId, input.slug);
      if (!inspected) {
        throw new BadRequestException(`INVALID_DOTAGENTS_TOOL_PACK:${input.slug}/index.ts must export default defineToolPack(...)`);
      }
      return inspected;
    } catch (error) {
      if (previous !== null) await this.writeAtomically(absolutePath, previous);
      else await unlink(absolutePath).catch(() => undefined);
      throw error instanceof BadRequestException
        ? error
        : new BadRequestException(`INVALID_DOTAGENTS_TOOL_PACK:${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async deleteTool(input: { scope: DotAgentsToolScope; projectId: string | null; packSlug: string; slug: string }): Promise<void> {
    this.assertSlug(input.slug, 'tool');
    this.assertGroupSlug(input.packSlug);
    const root = await this.rootFor(input.scope, input.projectId);
    const directory = join(root, DOTAGENTS_LAYOUT.toolsDir, input.packSlug);
    const path = join(directory, `${input.slug}.ts`);
    await unlink(path).catch(() => {
      throw new NotFoundException(`TOOL_NOT_FOUND:${input.slug}`);
    });
    for (const name of await readdir(directory).catch(() => [] as string[])) {
      if (AUX_SOURCE_FILE.test(name) && !name.startsWith('_') && sourceFileBelongsTo(name, input.slug)) {
        await unlink(join(directory, name)).catch(() => undefined);
      }
    }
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
    if (input.scope === 'project' && input.projectId) {
      const globalPackIndex = join(this.userRoot(), DOTAGENTS_LAYOUT.toolsDir, input.packSlug, 'index.ts');
      if (await this.exists(globalPackIndex)) {
        await this.linkGlobalPack({ projectId: input.projectId, packSlug: input.packSlug });
        return { installed: true };
      }
    }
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
    let written = 0;
    const slugs: string[] = [];
    for (const tool of tools) {
      slugs.push(tool.name);
      const filePath = join(directory, `${tool.name}.ts`);
      if (overwriteExisting || !(await this.exists(filePath))) {
        await this.writeAtomically(filePath, nativeToolSource(tool));
        written += 1;
      }
    }
    const packPath = join(directory, 'index.ts');
    if (overwriteExisting || !(await this.exists(packPath))) {
      const imports = slugs.map((slug, idx) => `import tool_${idx} from './${slug}';`).join('\n');
      const refs = slugs.map((_, idx) => `tool_${idx}`).join(', ');
      const barrel = `import { defineToolPack } from '@dotagents/sdk';\n${imports}\n\nexport default defineToolPack({\n  name: ${JSON.stringify(group)},\n  description: ${JSON.stringify(`${tools.length} built-in ${group} tools`)},\n  tools: [${refs}],\n});\n`;
      await this.writeAtomically(packPath, barrel);
    }
    return written;
  }

  private async scan(root: string, scope: DotAgentsToolScope, projectId: string | null): Promise<ScopedDotAgentsTools> {
    if (scope === 'project') {
      await this.sdkSync?.cleanupLegacyAgentsSdkArtifacts(root).catch(() => undefined);
    }
    const toolsDirectory = join(root, DOTAGENTS_LAYOUT.toolsDir);
    const entries = await readdir(toolsDirectory, { withFileTypes: true }).catch(() => []);
    const tools: ScopedDotAgentsTool[] = [];
    const packs: ScopedDotAgentsToolPack[] = [];
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (entry.name.startsWith('.') || entry.name.startsWith('_')) continue;
      const absolutePath = join(toolsDirectory, entry.name);
      if (entry.isDirectory()) {
        const packIndex = join(absolutePath, 'index.ts');
        if (await this.exists(packIndex)) {
          const pack = await this.readPack(packIndex, root, scope, projectId, entry.name);
          if (pack) {
            packs.push(pack);
            // If this pack index re-exports a whole global pack without sibling files, expose its tools too
            const dirEntries = await readdir(absolutePath, { withFileTypes: true }).catch(() => []);
            const siblingToolFiles = dirEntries.filter(
              (f) => f.isFile() && TS_FILE.test(f.name) && !TEST_OR_TYPE_FILE.test(f.name) && !f.name.startsWith('_') && f.name !== 'index.ts',
            );
            if (siblingToolFiles.length === 0 && pack.definition.trusted !== false) {
              const packMod = await importDotAgentsModule<{ default?: unknown }>(packIndex).catch(() => null);
              if (packMod && isDefinedToolPack(packMod.default)) {
                const { linkKind, linkedFrom } = detectLinkMetadata(pack.source);
                for (const tool of packMod.default.tools) {
                  tools.push({
                    slug: tool.name,
                    packSlug: entry.name,
                    scope,
                    projectId,
                    scopeRoot: root,
                    relativePath: join(DOTAGENTS_DIR, DOTAGENTS_LAYOUT.toolsDir, entry.name, 'index.ts'),
                    absolutePath: packIndex,
                    overridesGlobal: false,
                    overriddenByProject: false,
                    linkKind,
                    linkedFrom,
                    definition: serializeToolMetadata(tool, entry.name),
                    source: pack.source,
                  });
                }
              }
            }
          }
        }
        for (const file of (await readdir(absolutePath, { withFileTypes: true }).catch(() => [])).sort((a, b) => a.name.localeCompare(b.name))) {
          if (!file.isFile() || !TS_FILE.test(file.name) || TEST_OR_TYPE_FILE.test(file.name) || file.name.startsWith('_') || file.name === 'index.ts') {
            continue;
          }
          const tool = await this.readTool(join(absolutePath, file.name), root, scope, projectId, entry.name);
          if (tool) tools.push(tool);
        }
      }
      // Loose root `.agents/tools/*.ts` files are ignored: every tool must live inside a group folder.
    }
    return { tools, packs };
  }

  private async readPack(
    absolutePath: string,
    root: string,
    scope: DotAgentsToolScope,
    projectId: string | null,
    slug: string,
  ): Promise<ScopedDotAgentsToolPack | null> {
    const source = await readFile(absolutePath, 'utf8').catch(() => null);
    if (!source) return null;
    const relativePath = join(DOTAGENTS_DIR, DOTAGENTS_LAYOUT.toolsDir, slug, 'index.ts');
    const { linkKind } = detectLinkMetadata(source);
    if (scope === 'project' && projectId) {
      const project = await this.projectTrustState(projectId);
      const trust = await isProjectDotAgentsSourceTrusted({ projectId, project, relativePath, source, linkKind });
      if (!trust.trusted) {
        return {
          slug,
          scope,
          projectId,
          scopeRoot: root,
          relativePath,
          absolutePath,
          definition: {
            name: slug,
            slug,
            description: 'Untrusted project tool pack (awaiting trust approval)',
            version: '1.0.0',
            icon: 'wrench',
            tags: [],
            toolNames: [],
            trusted: false,
            trustDigest: trust.digest,
          },
          source,
        };
      }
    }
    const mod = await importDotAgentsModule<{ default?: unknown }>(absolutePath).catch(() => null);
    if (!mod || !isDefinedToolPack(mod.default)) return null;
    return {
      slug,
      scope,
      projectId,
      scopeRoot: root,
      relativePath,
      absolutePath,
      definition: serializePackMetadata(mod.default, slug),
      source,
    };
  }

  private async readTool(
    absolutePath: string,
    root: string,
    scope: DotAgentsToolScope,
    projectId: string | null,
    packSlug: string,
  ): Promise<ScopedDotAgentsTool | null> {
    const source = await readFile(absolutePath, 'utf8').catch(() => null);
    if (!source) return null;
    const slug = basename(absolutePath).replace(TS_FILE, '');
    const relativePath = join(DOTAGENTS_DIR, DOTAGENTS_LAYOUT.toolsDir, packSlug, basename(absolutePath));
    const { linkKind, linkedFrom } = detectLinkMetadata(source);
    const sourceFiles = await this.readSourceFiles(dirname(absolutePath), slug);
    if (scope === 'project' && projectId) {
      const project = await this.projectTrustState(projectId);
      const trust = await isProjectDotAgentsSourceTrusted({ projectId, project, relativePath, source, linkKind });
      if (!trust.trusted) {
        const staticMeta = parseStaticDotAgentsToolMetadata(source, slug, packSlug, trust.digest);
        if (!staticMeta) return null;
        return {
          slug,
          packSlug,
          scope,
          projectId,
          scopeRoot: root,
          relativePath,
          absolutePath,
          overridesGlobal: false,
          overriddenByProject: false,
          linkKind,
          linkedFrom,
          definition: staticMeta as unknown as Record<string, unknown>,
          source,
          ...(sourceFiles ? { sourceFiles } : {}),
        };
      }
    }
    const mod = await importDotAgentsModule<{ default?: unknown }>(absolutePath).catch(() => null);
    if (!mod || !isDefinedTool(mod.default)) return null;
    const defined = mod.default;
    return {
      slug,
      packSlug,
      scope,
      projectId,
      scopeRoot: root,
      relativePath,
      absolutePath,
      overridesGlobal: false,
      overriddenByProject: false,
      linkKind,
      linkedFrom,
      definition: serializeToolMetadata(defined, packSlug),
      source,
      ...(sourceFiles ? { sourceFiles } : {}),
    };
  }

  private async projectTrustState(projectId: string | null): Promise<{ harnessSharingEnabled?: boolean | null; harnessAdoptionStatus?: string | null } | null> {
    if (!projectId) return null;
    const project = await this.dataSource
      .getRepository(ProjectEntity)
      .findOneBy({ id: projectId as never })
      .catch(() => null);
    return project
      ? {
          harnessSharingEnabled: project.harnessSharingEnabled,
          harnessAdoptionStatus: project.harnessAdoptionStatus,
        }
      : null;
  }

  private async readSourceFiles(directory: string, slug: string): Promise<Record<string, string> | undefined> {
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
    const files: Record<string, string> = {};
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (!entry.isFile() || !AUX_SOURCE_FILE.test(entry.name) || !sourceFileBelongsTo(entry.name, slug)) continue;
      const content = await readFile(join(directory, entry.name), 'utf8').catch(() => null);
      if (content !== null) files[entry.name] = content;
    }
    return Object.keys(files).length > 0 ? files : undefined;
  }

  private assertSourceFileName(name: string, slug?: string): void {
    if (basename(name) !== name || !AUX_SOURCE_FILE.test(name) || (slug && !sourceFileBelongsTo(name, slug))) {
      throw new BadRequestException(`INVALID_SOURCE_FILE:${name}`);
    }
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

  private exists(path: string): Promise<boolean> {
    return access(path)
      .then(() => true)
      .catch(() => false);
  }

  private async rootFor(scope: DotAgentsToolScope, projectId: string | null): Promise<string> {
    if (scope === 'user') return this.userRoot();
    const root = await this.projectRoot(projectId);
    if (!root) throw new BadRequestException('PROJECT_ROOT_REQUIRED');
    return root;
  }

  private userRoot(): string {
    return resolveDotAgentsUserRoot();
  }

  private async projectRoot(projectId: string | null): Promise<string | null> {
    if (!projectId) return null;
    const project = await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: projectId as never });
    const dedicated = project?.harnessRepositoryPath?.trim();
    if (dedicated) return dedicated;
    const localFolderPath = project?.localFolderPath?.trim();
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

  private key(packSlug: string, slug: string): string {
    return `${packSlug}:${slug}`;
  }

  private assertGroupSlug(value: string | null | undefined): void {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed) {
      throw new BadRequestException('TOOL_GROUP_REQUIRED');
    }
    this.assertSlug(trimmed, 'group');
  }

  private assertSlug(value: string, label: string): void {
    if (!isValidDotAgentsSlug(value) && !isValidDotAgentsSlug(value.replaceAll('_', '-'))) {
      throw new BadRequestException(`INVALID_${label.toUpperCase()}_SLUG:${value}`);
    }
  }
}
