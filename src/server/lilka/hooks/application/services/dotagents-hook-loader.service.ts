import { access, copyFile, mkdir, readdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { ModelInteractionKind } from '@/server/lilka/models/domain/services/model-kind-classifier';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import {
  DOTAGENTS_DIR,
  DOTAGENTS_LAYOUT,
  type DotAgentsAgentHooksByEvent,
  DotAgentsSdkSyncService,
  importDotAgentsModule,
  invalidateDotAgentsPackModules,
  isProjectDotAgentsSourceTrusted,
  isValidDotAgentsSlug,
  parseAgentMarkdown,
  parseDotAgentsBackendEntry,
  parseStaticDotAgentsHookMetadata,
  recordTrustedDotAgentsDigest,
  registerDotAgentsModuleResolver,
  serializeAgentMarkdown,
  toDotAgentsSlug,
} from '@/server/shared/dotagents';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { type HookEventName, HookEventNameSchema } from '@/server/shared/hooks';
import {
  type AnyDefinedHook,
  type DefinedHookPack,
  DOTAGENTS_HOOK_EVENTS,
  type DotAgentsHookModelsConfig,
  isDefinedHook,
  isDefinedHookPack,
} from '@/shared/dotagents-sdk';
import { findOfficialHookPack, OFFICIAL_HOOK_PACKS } from '../../outbound/catalog/official-hook-packs.catalog';

export type DotAgentsHookScope = 'user' | 'project';
export type DotAgentsHookLinkKind = 'reexport' | 'extended' | 'local';

export interface ScopedDotAgentsHook {
  slug: string;
  packSlug?: string | null;
  event: HookEventName;
  ref: string;
  scope: DotAgentsHookScope;
  projectId: string | null;
  scopeRoot: string;
  relativePath: string;
  absolutePath: string;
  overridesGlobal: boolean;
  overriddenByProject: boolean;
  linkKind: DotAgentsHookLinkKind;
  linkedFrom: string | null;
  definition: Record<string, unknown>;
  source: string;
}

export interface ScopedDotAgentsHookPack {
  slug: string;
  scope: DotAgentsHookScope;
  projectId: string | null;
  scopeRoot: string;
  relativePath: string;
  absolutePath: string;
  overridesGlobal: boolean;
  overriddenByProject: boolean;
  linkKind: DotAgentsHookLinkKind;
  linkedFrom: string | null;
  definition: Record<string, unknown>;
  source: string;
  hooks: ScopedDotAgentsHook[];
}

export interface ScopedDotAgentsHookPacks {
  packs: ScopedDotAgentsHookPack[];
  events: HookEventName[];
}

export interface ScopedDotAgentsHooks {
  hooks: ScopedDotAgentsHook[];
  events: HookEventName[];
}

export interface ResolvedAgentHooksForEvent {
  hooks: Array<{
    ref: string;
    hook: AnyDefinedHook;
    packModels?: DotAgentsHookModelsConfig;
    scope: DotAgentsHookScope;
    scopeRoot: string;
    absolutePath: string;
  }>;
  diagnostics: Array<{ ref: string; code: string; message: string }>;
}

export interface OfficialHookPackSummary {
  slug: string;
  name: string;
  description: string;
  version: string;
  publisher: string;
  tags: string[];
  publishedAt: string;
  hooks: Array<{
    slug: string;
    name: string;
    event: HookEventName;
    description: string;
    enabled: boolean;
  }>;
  installedInUser: boolean;
  installedInProject: boolean;
}

export interface AgentDotAgentsBindings {
  agentSlug: string;
  agentPath: string;
  scope: DotAgentsHookScope;
  supportModel: string | null;
  hookPack: string | null;
  tools: string[];
  hooks: Partial<Record<HookEventName, string | null>>;
}

const TS_FILE = /\.(?:ts|mts)$/i;
const TEST_OR_TYPE_FILE = /(?:\.test|\.spec|\.d)\.(?:ts|mts)$/i;
const REEXPORT_PATTERN = /export\s+(?:\{\s*default(?:\s+as\s+\w+)?\s*\}|\*)\s+from\s+['"](@agents\/hooks\/[^'"]+)['"]/;
const EXTEND_IMPORT_PATTERN = /from\s+['"](@agents\/hooks\/[^'"]+)['"]/;

function detectLinkMetadata(source: string): {
  linkKind: DotAgentsHookLinkKind;
  linkedFrom: string | null;
} {
  const reexport = REEXPORT_PATTERN.exec(source);
  if (reexport) return { linkKind: 'reexport', linkedFrom: reexport[1] };
  const imported = EXTEND_IMPORT_PATTERN.exec(source);
  if (imported) return { linkKind: 'extended', linkedFrom: imported[1] };
  return { linkKind: 'local', linkedFrom: null };
}

function serializeHookMetadata(hook: AnyDefinedHook): Record<string, unknown> {
  return {
    name: hook.name,
    description: hook.description,
    event: hook.event,
    version: hook.version,
    tags: [...hook.tags],
    enabled: hook.enabled,
    order: hook.order,
    parallel: hook.parallel,
    timeoutMs: hook.timeoutMs,
    onFailure: hook.onFailure,
    ...(hook.match ? { match: hook.match } : {}),
    ...(hook.models ? { models: { ...hook.models } } : {}),
    capabilities: [...hook.capabilities],
  };
}

function serializeHookPackMetadata(pack: DefinedHookPack, slug: string): Record<string, unknown> {
  return {
    name: pack.name,
    slug,
    description: pack.description,
    version: pack.version,
    tags: [...pack.tags],
    enabled: pack.enabled,
    ...(pack.models ? { models: { ...pack.models } } : {}),
    hookNames: pack.hooks.map((hook) => hook.name),
    events: [...new Set(pack.hooks.map((hook) => hook.event))],
  };
}

function parseEventFolder(name: string): HookEventName | null {
  const parsed = HookEventNameSchema.safeParse(name);
  return parsed.success ? parsed.data : null;
}

/**
 * TS-first filesystem loader & catalog for event-organized `.agents/hooks/<event>/<slug>.ts`
 * (global `~/.agents/hooks/<event>/` and project `{project}/.agents/hooks/<event>/`).
 *
 * Loose files directly inside `.agents/hooks/*.ts` are never loaded. Each agent
 * selects at most one hook per lifecycle event folder in `AGENT.md` / `agent.md`.
 */
@Injectable()
export class DotAgentsHookLoaderService {
  constructor(
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
    @Optional() private readonly sdkSync?: DotAgentsSdkSyncService,
  ) {}

  async list(projectId: string | null): Promise<ScopedDotAgentsHooks> {
    registerDotAgentsModuleResolver();
    const userRoot = this.userRoot();
    const projectRoot = await this.projectRoot(projectId);
    const user = await this.scan(userRoot, 'user', null);
    const project = projectRoot ? await this.scan(projectRoot, 'project', projectId) : { hooks: [], events: [...DOTAGENTS_HOOK_EVENTS] };
    const userRefs = new Set(user.hooks.map((hook) => hook.ref));
    const projectRefs = new Set(project.hooks.map((hook) => hook.ref));
    const hooks = [...user.hooks, ...project.hooks].map((hook) => ({
      ...hook,
      overridesGlobal: hook.scope === 'project' && userRefs.has(hook.ref),
      overriddenByProject: hook.scope === 'user' && projectRefs.has(hook.ref),
    }));
    return { hooks, events: [...DOTAGENTS_HOOK_EVENTS] };
  }

  async listGlobalCatalog(): Promise<ScopedDotAgentsHooks> {
    registerDotAgentsModuleResolver();
    return this.scan(this.userRoot(), 'user', null);
  }

  async listProjectHooks(projectId: string): Promise<ScopedDotAgentsHooks> {
    registerDotAgentsModuleResolver();
    const projectRoot = await this.projectRoot(projectId);
    if (!projectRoot) return { hooks: [], events: [...DOTAGENTS_HOOK_EVENTS] };
    return this.scan(projectRoot, 'project', projectId);
  }

  async saveHookSource(input: {
    scope: DotAgentsHookScope;
    projectId: string | null;
    event: HookEventName;
    slug: string;
    source: string;
  }): Promise<ScopedDotAgentsHook> {
    const validEvent = parseEventFolder(input.event);
    if (!validEvent) {
      throw new BadRequestException(`INVALID_HOOK_EVENT:${String(input.event)}`);
    }
    this.assertSlug(input.slug, 'hook');
    const root = await this.rootFor(input.scope, input.projectId);
    if (input.scope === 'project') {
      await this.sdkSync?.syncUserSdk(this.userRoot());
      await this.sdkSync?.cleanupLegacyAgentsSdkArtifacts(root);
    } else {
      await this.sdkSync?.syncUserSdk(root);
    }
    const directory = join(root, DOTAGENTS_LAYOUT.hooksDir, validEvent);
    await mkdir(directory, { recursive: true });
    const absolutePath = join(directory, `${input.slug}.ts`);
    const previous = await readFile(absolutePath, 'utf8').catch(() => null);
    await this.writeAtomically(absolutePath, input.source);
    invalidateDotAgentsPackModules();

    try {
      const inspected = await this.readHook(absolutePath, root, input.scope, input.projectId, validEvent, true);
      if (!inspected) {
        throw new BadRequestException(`INVALID_DOTAGENTS_HOOK_MODULE:${validEvent}/${input.slug}.ts must export default defineHook(...)`);
      }
      return inspected;
    } catch (error) {
      if (previous !== null) await this.writeAtomically(absolutePath, previous);
      else await unlink(absolutePath).catch(() => undefined);
      throw error instanceof BadRequestException
        ? error
        : new BadRequestException(`INVALID_DOTAGENTS_HOOK_MODULE:${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Clones a single reference hook from `~/.agents/hooks/<event>/<slug>.ts`
   * literally into `{project}/.agents/hooks/<event>/<localSlug>.ts` (full code
   * copy — never a re-export stub or `.extend()` wrapper).
   */
  async linkGlobalHook(input: { projectId: string; event: HookEventName; globalHookSlug: string; localSlug?: string }): Promise<ScopedDotAgentsHook> {
    const validEvent = parseEventFolder(input.event);
    if (!validEvent) {
      throw new BadRequestException(`INVALID_HOOK_EVENT:${String(input.event)}`);
    }
    this.assertSlug(input.globalHookSlug, 'hook');
    const localSlug = input.localSlug?.trim() || input.globalHookSlug;
    this.assertSlug(localSlug, 'hook');

    const globalPath = join(this.userRoot(), DOTAGENTS_LAYOUT.hooksDir, validEvent, `${input.globalHookSlug}.ts`);
    if (!(await this.exists(globalPath))) {
      throw new NotFoundException(`GLOBAL_HOOK_NOT_FOUND:${validEvent}/${input.globalHookSlug}`);
    }
    const source = await readFile(globalPath, 'utf8');
    return this.saveHookSource({
      scope: 'project',
      projectId: input.projectId,
      event: validEvent,
      slug: localSlug,
      source,
    });
  }

  async listPacks(projectId: string | null): Promise<ScopedDotAgentsHookPacks> {
    registerDotAgentsModuleResolver();
    const userRoot = this.userRoot();
    const projectRoot = await this.projectRoot(projectId);
    const user = await this.scanPacks(userRoot, 'user', null);
    const project = projectRoot ? await this.scanPacks(projectRoot, 'project', projectId) : [];
    const userSlugs = new Set(user.map((pack) => pack.slug));
    const projectSlugs = new Set(project.map((pack) => pack.slug));
    const packs = [...user, ...project].map((pack) => ({
      ...pack,
      overridesGlobal: pack.scope === 'project' && userSlugs.has(pack.slug),
      overriddenByProject: pack.scope === 'user' && projectSlugs.has(pack.slug),
    }));
    return { packs, events: [...DOTAGENTS_HOOK_EVENTS] };
  }

  async listGlobalHookPacks(): Promise<ScopedDotAgentsHookPacks> {
    registerDotAgentsModuleResolver();
    return {
      packs: await this.scanPacks(this.userRoot(), 'user', null),
      events: [...DOTAGENTS_HOOK_EVENTS],
    };
  }

  async listOfficialHookPacks(projectId: string | null): Promise<OfficialHookPackSummary[]> {
    const userPacks = new Set((await this.scanPacks(this.userRoot(), 'user', null)).map((pack) => pack.slug));
    const projectRoot = await this.projectRoot(projectId);
    const projectPacks = new Set(projectRoot ? (await this.scanPacks(projectRoot, 'project', projectId)).map((pack) => pack.slug) : []);

    return OFFICIAL_HOOK_PACKS.map((pack) => ({
      slug: pack.slug,
      name: pack.name,
      description: pack.description,
      version: pack.version,
      publisher: pack.publisher,
      tags: [...pack.tags],
      publishedAt: pack.publishedAt,
      hooks: pack.hooks.map((hook) => ({
        slug: hook.slug,
        name: hook.name,
        event: hook.event,
        description: hook.description,
        enabled: hook.enabled,
      })),
      installedInUser: userPacks.has(pack.slug),
      installedInProject: projectPacks.has(pack.slug),
    }));
  }

  async installOfficialHookPack(input: {
    packSlug: string;
    scope: DotAgentsHookScope;
    projectId: string | null;
    agentName?: string;
  }): Promise<{ pack: ScopedDotAgentsHookPack; boundAgent: string | null }> {
    const spec = findOfficialHookPack(input.packSlug);
    if (!spec) {
      throw new NotFoundException(`OFFICIAL_HOOK_PACK_NOT_FOUND:${input.packSlug}`);
    }
    const root = await this.rootFor(input.scope, input.projectId);
    const indexPath = join(root, DOTAGENTS_LAYOUT.hooksDir, spec.slug, 'index.ts');

    // Create base pack manifest if missing, or reset manifest before syncing official hook files.
    if (!(await this.exists(indexPath))) {
      await this.createHookPack({
        scope: input.scope,
        projectId: input.projectId,
        packSlug: spec.slug,
        name: spec.name,
        description: spec.description,
      });
    }

    for (const hook of spec.hooks) {
      await this.savePackHookSource({
        scope: input.scope,
        projectId: input.projectId,
        packSlug: spec.slug,
        slug: hook.slug,
        source: hook.source,
      });
    }

    const refreshed = await this.readHookPack(indexPath, root, input.scope, input.projectId, spec.slug);
    if (!refreshed) {
      throw new BadRequestException(`INVALID_DOTAGENTS_HOOK_PACK:${spec.slug}`);
    }

    let boundAgent: string | null = null;
    if (input.agentName?.trim()) {
      const bindings = await this.writeAgentBindings({
        projectId: input.projectId,
        agentName: input.agentName.trim(),
        hookPack: spec.slug,
      }).catch(() => null);
      if (bindings) boundAgent = bindings.agentSlug;
    }

    return { pack: refreshed, boundAgent };
  }

  async createHookPack(input: {
    scope: DotAgentsHookScope;
    projectId: string | null;
    packSlug: string;
    name?: string;
    description?: string;
  }): Promise<ScopedDotAgentsHookPack> {
    this.assertPackSlug(input.packSlug);
    const root = await this.rootFor(input.scope, input.projectId);
    const indexPath = join(root, DOTAGENTS_LAYOUT.hooksDir, input.packSlug, 'index.ts');
    if (await this.exists(indexPath)) {
      throw new BadRequestException(`HOOK_PACK_ALREADY_EXISTS:${input.packSlug}`);
    }
    const displayName = input.name?.trim() || input.packSlug;
    const description = input.description?.trim() ?? '';
    const source = `import { defineHookPack } from '@dotagents/sdk';

export default defineHookPack({
  name: ${JSON.stringify(displayName)},
  description: ${JSON.stringify(description)},
  version: '1.0.0',
  enabled: true,
  hooks: [],
});
`;
    return this.saveHookPackSource({
      scope: input.scope,
      projectId: input.projectId,
      packSlug: input.packSlug,
      source,
    });
  }

  async saveHookPackSource(input: { scope: DotAgentsHookScope; projectId: string | null; packSlug: string; source: string }): Promise<ScopedDotAgentsHookPack> {
    this.assertPackSlug(input.packSlug);
    const root = await this.rootFor(input.scope, input.projectId);
    if (input.scope === 'project') {
      await this.sdkSync?.syncUserSdk(this.userRoot());
      await this.sdkSync?.cleanupLegacyAgentsSdkArtifacts(root);
    } else {
      await this.sdkSync?.syncUserSdk(root);
    }
    const directory = join(root, DOTAGENTS_LAYOUT.hooksDir, input.packSlug);
    await mkdir(directory, { recursive: true });
    const absolutePath = join(directory, 'index.ts');
    const previous = await readFile(absolutePath, 'utf8').catch(() => null);
    await this.writeAtomically(absolutePath, input.source);
    invalidateDotAgentsPackModules();

    try {
      const inspected = await this.readHookPack(absolutePath, root, input.scope, input.projectId, input.packSlug);
      if (!inspected) {
        throw new BadRequestException(`INVALID_DOTAGENTS_HOOK_PACK:${input.packSlug}/index.ts must export default defineHookPack(...)`);
      }
      return inspected;
    } catch (error) {
      if (previous !== null) await this.writeAtomically(absolutePath, previous);
      else await unlink(absolutePath).catch(() => undefined);
      throw error instanceof BadRequestException
        ? error
        : new BadRequestException(`INVALID_DOTAGENTS_HOOK_PACK:${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async savePackHookSource(input: {
    scope: DotAgentsHookScope;
    projectId: string | null;
    packSlug: string;
    slug: string;
    source: string;
  }): Promise<ScopedDotAgentsHook> {
    this.assertPackSlug(input.packSlug);
    this.assertSlug(input.slug, 'hook');
    if (input.slug === 'index') {
      throw new BadRequestException('INVALID_HOOK_SLUG:index');
    }
    const root = await this.rootFor(input.scope, input.projectId);
    if (input.scope === 'project') {
      await this.sdkSync?.syncUserSdk(this.userRoot());
      await this.sdkSync?.cleanupLegacyAgentsSdkArtifacts(root);
    } else {
      await this.sdkSync?.syncUserSdk(root);
    }
    const directory = join(root, DOTAGENTS_LAYOUT.hooksDir, input.packSlug);
    const indexPath = join(directory, 'index.ts');
    if (!(await this.exists(indexPath))) {
      throw new NotFoundException(`HOOK_PACK_NOT_FOUND:${input.packSlug}`);
    }

    const absolutePath = join(directory, `${input.slug}.ts`);
    const previous = await readFile(absolutePath, 'utf8').catch(() => null);
    await this.writeAtomically(absolutePath, input.source);
    invalidateDotAgentsPackModules();

    try {
      const inspected = await this.readPackHook(absolutePath, root, input.scope, input.projectId, input.packSlug);
      if (!inspected) {
        throw new BadRequestException(`INVALID_DOTAGENTS_HOOK_MODULE:${input.packSlug}/${input.slug}.ts must export default defineHook(...)`);
      }
      await this.ensurePackIndexIncludesHook(indexPath, input.slug, root, input.scope, input.projectId, input.packSlug);
      return inspected;
    } catch (error) {
      if (previous !== null) await this.writeAtomically(absolutePath, previous);
      else await unlink(absolutePath).catch(() => undefined);
      throw error instanceof BadRequestException
        ? error
        : new BadRequestException(`INVALID_DOTAGENTS_HOOK_MODULE:${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async setPackHookEnabled(input: {
    scope: DotAgentsHookScope;
    projectId: string | null;
    packSlug: string;
    slug: string;
    enabled: boolean;
  }): Promise<ScopedDotAgentsHook> {
    this.assertPackSlug(input.packSlug);
    this.assertSlug(input.slug, 'hook');
    if (input.slug === 'index') {
      throw new BadRequestException('INVALID_HOOK_SLUG:index');
    }
    const root = await this.rootFor(input.scope, input.projectId);
    const absolutePath = join(root, DOTAGENTS_LAYOUT.hooksDir, input.packSlug, `${input.slug}.ts`);
    const source = await readFile(absolutePath, 'utf8').catch(() => null);
    if (!source) {
      throw new NotFoundException(`HOOK_NOT_FOUND:${input.packSlug}/${input.slug}`);
    }
    const nextSource = patchHookEnabledInSource(source, input.enabled);
    if (!nextSource) {
      throw new BadRequestException(`HOOK_NOT_TOGGLEABLE:${input.packSlug}/${input.slug}`);
    }
    return this.savePackHookSource({
      scope: input.scope,
      projectId: input.projectId,
      packSlug: input.packSlug,
      slug: input.slug,
      source: nextSource,
    });
  }

  async updateHookModels(input: {
    scope: DotAgentsHookScope;
    projectId: string | null;
    packSlug: string;
    hookSlug?: string | null;
    models: DotAgentsHookModelsConfig;
  }): Promise<{ updated: boolean }> {
    this.assertPackSlug(input.packSlug);
    const root = await this.rootFor(input.scope, input.projectId);
    const cleaned = cleanModelsConfig(input.models);
    if (cleaned) {
      await this.assertValidHookModelKinds(cleaned);
    }

    if (input.hookSlug?.trim()) {
      const slug = input.hookSlug.trim();
      this.assertSlug(slug, 'hook');
      const absolutePath = join(root, DOTAGENTS_LAYOUT.hooksDir, input.packSlug, `${slug}.ts`);
      const source = await readFile(absolutePath, 'utf8').catch(() => null);
      if (!source) throw new NotFoundException(`HOOK_NOT_FOUND:${input.packSlug}/${slug}`);
      const nextSource = patchModelsInSource(source, 'defineHook', cleaned);
      if (!nextSource) throw new BadRequestException(`HOOK_MODELS_NOT_PATCHABLE:${input.packSlug}/${slug}`);
      await this.savePackHookSource({
        scope: input.scope,
        projectId: input.projectId,
        packSlug: input.packSlug,
        slug,
        source: nextSource,
      });
      return { updated: true };
    }

    const indexPath = join(root, DOTAGENTS_LAYOUT.hooksDir, input.packSlug, 'index.ts');
    const source = await readFile(indexPath, 'utf8').catch(() => null);
    if (!source) throw new NotFoundException(`HOOK_PACK_NOT_FOUND:${input.packSlug}`);
    const nextSource = patchModelsInSource(source, 'defineHookPack', cleaned);
    if (!nextSource) throw new BadRequestException(`HOOK_PACK_MODELS_NOT_PATCHABLE:${input.packSlug}`);
    await this.saveHookPackSource({
      scope: input.scope,
      projectId: input.projectId,
      packSlug: input.packSlug,
      source: nextSource,
    });
    return { updated: true };
  }

  private async assertValidHookModelKinds(models: DotAgentsHookModelsConfig): Promise<void> {
    if (!this.dataSource) return;
    const checks: Array<{
      slot: keyof DotAgentsHookModelsConfig;
      expected: ModelInteractionKind;
      label: string;
    }> = [
      {
        slot: 'model',
        expected: 'generative',
        label: 'Modelo principal (ctx.model)',
      },
      {
        slot: 'support',
        expected: 'generative',
        label: 'Modelo de suporte (ctx.supportModel)',
      },
      {
        slot: 'decisions',
        expected: 'choice',
        label: 'Decisions (ctx.decisions)',
      },
      {
        slot: 'embeddings',
        expected: 'embedding',
        label: 'Embeddings (ctx.embeddings)',
      },
    ];
    const repo = this.dataSource.getRepository(ModelEntity);

    for (const check of checks) {
      const ref = models[check.slot]?.trim();
      if (!ref || ref === 'disabled') continue;
      const parsed = parseDotAgentsBackendEntry(ref);
      const modelName = parsed.kind === 'model' ? parsed.model : ref;
      const providerHint = parsed.kind === 'model' ? parsed.provider : 'default';
      const candidates = await repo.find({ where: { name: modelName }, relations: { provider: true } }).catch(() => []);
      const matched =
        candidates.find((item) => item.provider && (providerHint === 'default' || item.provider.name.toLowerCase() === providerHint.toLowerCase())) ??
        candidates[0];
      if (matched && matched.interactionKind !== check.expected) {
        throw new BadRequestException(
          `${check.label} exige um modelo da categoria "${check.expected}". O modelo "${ref}" pertence à categoria "${matched.interactionKind}".`,
        );
      }
    }
  }

  async deletePackHook(input: { scope: DotAgentsHookScope; projectId: string | null; packSlug: string; slug: string }): Promise<void> {
    this.assertPackSlug(input.packSlug);
    this.assertSlug(input.slug, 'hook');
    const root = await this.rootFor(input.scope, input.projectId);
    const directory = join(root, DOTAGENTS_LAYOUT.hooksDir, input.packSlug);
    await unlink(join(directory, `${input.slug}.ts`)).catch(() => {
      throw new NotFoundException(`HOOK_NOT_FOUND:${input.packSlug}/${input.slug}`);
    });
    const indexPath = join(directory, 'index.ts');
    await this.removeHookFromPackIndex(indexPath, input.slug);
    invalidateDotAgentsPackModules();
  }

  /**
   * Clones an entire reference hook pack from `~/.agents/hooks/<packSlug>/`
   * literally into `{project}/.agents/hooks/<packSlug>/` (copying `index.ts`
   * and every sibling module/helper file — never a re-export stub).
   */
  async linkGlobalHookPack(input: { projectId: string; packSlug: string }): Promise<ScopedDotAgentsHookPack> {
    this.assertPackSlug(input.packSlug);
    const globalPackDir = join(this.userRoot(), DOTAGENTS_LAYOUT.hooksDir, input.packSlug);
    const globalPackIndex = join(globalPackDir, 'index.ts');
    if (!(await this.exists(globalPackIndex))) {
      throw new NotFoundException(`GLOBAL_HOOK_PACK_NOT_FOUND:${input.packSlug}`);
    }
    const projectRoot = await this.rootFor('project', input.projectId);
    await this.sdkSync?.syncUserSdk(this.userRoot());
    await this.sdkSync?.cleanupLegacyAgentsSdkArtifacts(projectRoot);
    const targetPackDir = join(projectRoot, DOTAGENTS_LAYOUT.hooksDir, input.packSlug);
    await copyHookDirectoryFiles(globalPackDir, targetPackDir, true);
    invalidateDotAgentsPackModules();
    const inspected = await this.readHookPack(join(targetPackDir, 'index.ts'), projectRoot, 'project', input.projectId, input.packSlug);
    if (!inspected) {
      throw new BadRequestException(`INVALID_DOTAGENTS_HOOK_PACK:${input.packSlug}/index.ts must export default defineHookPack(...)`);
    }
    return inspected;
  }

  /**
   * Clones all reference hooks and hook packs from `~/.agents/hooks/` physically
   * into the active project's `./.agents/hooks/` directory.
   */
  async cloneAllGlobalHooksToProject(input: { projectId: string; overwriteExisting?: boolean }): Promise<{ packs: number; files: number }> {
    const projectRoot = await this.rootFor('project', input.projectId);
    await this.sdkSync?.syncUserSdk(this.userRoot());
    await this.sdkSync?.cleanupLegacyAgentsSdkArtifacts(projectRoot);
    const result = await cloneGlobalHooksDirectory(this.userRoot(), projectRoot, { overwriteExisting: input.overwriteExisting });
    if (result.files > 0) invalidateDotAgentsPackModules();
    return result;
  }

  async deleteHookPack(input: { scope: DotAgentsHookScope; projectId: string | null; packSlug: string }): Promise<void> {
    this.assertPackSlug(input.packSlug);
    const root = await this.rootFor(input.scope, input.projectId);
    await rm(join(root, DOTAGENTS_LAYOUT.hooksDir, input.packSlug), {
      recursive: true,
      force: false,
    }).catch(() => {
      throw new NotFoundException(`HOOK_PACK_NOT_FOUND:${input.packSlug}`);
    });
  }

  async deleteHook(input: { scope: DotAgentsHookScope; projectId: string | null; event: HookEventName; slug: string }): Promise<void> {
    const validEvent = parseEventFolder(input.event);
    if (!validEvent) {
      throw new BadRequestException(`INVALID_HOOK_EVENT:${String(input.event)}`);
    }
    this.assertSlug(input.slug, 'hook');
    const root = await this.rootFor(input.scope, input.projectId);
    const directory = join(root, DOTAGENTS_LAYOUT.hooksDir, validEvent);
    await unlink(join(directory, `${input.slug}.ts`)).catch(() => {
      throw new NotFoundException(`HOOK_NOT_FOUND:${validEvent}/${input.slug}`);
    });
  }

  /**
   * Reads an agent's portable tool and per-event hook selection from `AGENT.md` / `agent.md`.
   */
  async readAgentBindings(input: { projectId: string | null; agentName: string }): Promise<AgentDotAgentsBindings | null> {
    const located = await this.locateAgentFile(input.projectId, input.agentName);
    if (!located) return null;
    const raw = await readFile(located.agentPath, 'utf8');
    const doc = parseAgentMarkdown(raw);
    const supportModel = typeof doc.frontmatter.support_model === 'string' ? doc.frontmatter.support_model : null;
    const hookPack = typeof doc.frontmatter.hook_pack === 'string' && doc.frontmatter.hook_pack.trim() ? doc.frontmatter.hook_pack.trim() : null;
    const rawToolsField = (doc.frontmatter as Record<string, unknown>).tools;
    const topLevelTools = Array.isArray(rawToolsField)
      ? rawToolsField.filter((item): item is string => typeof item === 'string')
      : rawToolsField && typeof rawToolsField === 'object' && Array.isArray((rawToolsField as { allow?: unknown }).allow)
        ? (rawToolsField as { allow: unknown[] }).allow.filter((item): item is string => typeof item === 'string')
        : [];
    const capTools = [...(doc.frontmatter.capabilities?.tools?.allow ?? [])];
    const tools = [...new Set([...capTools, ...topLevelTools])];

    const normalizedHooks: Partial<Record<HookEventName, string | null>> = {};
    const rawHooks = doc.frontmatter.hooks ?? {};
    for (const [eventKey, value] of Object.entries(rawHooks)) {
      const event = parseEventFolder(eventKey);
      if (!event) continue;
      if (typeof value === 'string' && value.trim()) {
        normalizedHooks[event] = normalizeSelectedHookSlug(event, value);
      } else if (value === null) {
        normalizedHooks[event] = null;
      }
    }

    return {
      agentSlug: located.agentSlug,
      agentPath: located.agentPath,
      scope: located.scope,
      supportModel,
      hookPack,
      tools,
      hooks: normalizedHooks,
    };
  }

  /**
   * Updates an agent's `AGENT.md` / `agent.md` with its tool refs, selected hook
   * pack, optional legacy per-event hooks, and optional support_model without clobbering the prompt.
   */
  async writeAgentBindings(input: {
    projectId: string | null;
    agentName: string;
    tools?: string[];
    hookPack?: string | null;
    hooks?: DotAgentsAgentHooksByEvent;
    supportModel?: string | null;
  }): Promise<AgentDotAgentsBindings> {
    const located = await this.locateAgentFile(input.projectId, input.agentName);
    if (!located) {
      throw new NotFoundException(`AGENT_MD_NOT_FOUND:${input.agentName}`);
    }
    const existingSource = await readFile(located.agentPath, 'utf8');
    const doc = parseAgentMarkdown(existingSource);
    const cleanHooks =
      input.hooks !== undefined
        ? Object.fromEntries(
            Object.entries(input.hooks)
              .filter(([, value]) => typeof value === 'string' && value.trim().length > 0)
              .map(([eventKey, value]) => {
                const event = parseEventFolder(eventKey);
                return [eventKey, event && typeof value === 'string' ? normalizeSelectedHookSlug(event, value) : value];
              }),
          )
        : undefined;

    const normalizedHookPack = input.hookPack === undefined ? undefined : input.hookPack?.trim() ? input.hookPack.trim() : undefined;

    const nextFrontmatter = {
      ...doc.frontmatter,
      ...(input.supportModel !== undefined ? { support_model: input.supportModel ?? undefined } : {}),
      ...(input.hookPack !== undefined ? { hook_pack: normalizedHookPack } : {}),
      ...(cleanHooks !== undefined ? { hooks: cleanHooks } : {}),
      ...(input.tools !== undefined
        ? {
            capabilities: {
              ...doc.frontmatter.capabilities,
              advisors: doc.frontmatter.capabilities?.advisors ?? [],
              knowledge: doc.frontmatter.capabilities?.knowledge ?? [],
              tools: {
                mode: doc.frontmatter.capabilities?.tools?.mode ?? AgentCapabilityMode.DISCOVERY,
                execution: doc.frontmatter.capabilities?.tools?.execution ?? ToolExecutionMode.SYNC,
                deny: doc.frontmatter.capabilities?.tools?.deny ?? [],
                allow: input.tools,
              },
            },
          }
        : {}),
    };
    const serialized = serializeAgentMarkdown({ frontmatter: nextFrontmatter, systemPrompt: doc.systemPrompt }, existingSource);
    await this.writeAtomically(located.agentPath, serialized);
    const refreshed = await this.readAgentBindings({
      projectId: input.projectId,
      agentName: input.agentName,
    });
    if (!refreshed) throw new NotFoundException(`AGENT_MD_NOT_FOUND:${input.agentName}`);
    return refreshed;
  }

  /**
   * Resolves active `DefinedHook` instances for an agent on a specific lifecycle
   * event: prefers the selected `hook_pack` from `AGENT.md`, falling back to
   * legacy per-event `hooks.<event>` bindings when no pack is selected.
   */
  async resolveHooksForAgentEvent(input: { projectId: string | null; agentName: string; event: HookEventName }): Promise<ResolvedAgentHooksForEvent> {
    registerDotAgentsModuleResolver();
    const bindings = await this.readAgentBindings({
      projectId: input.projectId,
      agentName: input.agentName,
    });
    if (!bindings) return { hooks: [], diagnostics: [] };

    if (bindings.hookPack) {
      const packCatalog = await this.loadRuntimePackCatalog(input.projectId);
      const packEntry = packCatalog.get(bindings.hookPack);
      if (!packEntry) {
        return {
          hooks: [],
          diagnostics: [
            {
              ref: bindings.hookPack,
              code: 'HOOK_PACK_NOT_FOUND',
              message: `Hook pack "${bindings.hookPack}" was not found under hooks/${bindings.hookPack}/index.ts.`,
            },
          ],
        };
      }
      if (!packEntry.pack.enabled) {
        return { hooks: [], diagnostics: [] };
      }
      const matching = packEntry.pack.hooks
        .filter((hook) => hook.event === input.event && hook.enabled)
        .sort((left, right) => left.order - right.order)
        .map((hook) => ({
          ref: `${bindings.hookPack}/${hook.name}`,
          hook,
          packModels: packEntry.pack.models,
          scope: packEntry.scope,
          scopeRoot: packEntry.scopeRoot,
          absolutePath: packEntry.absolutePath,
        }));
      return { hooks: matching, diagnostics: [] };
    }

    const selected = bindings.hooks[input.event];
    if (!selected || !selected.trim()) {
      return { hooks: [], diagnostics: [] };
    }

    const catalog = await this.loadRuntimeCatalog(input.projectId);
    const slug = normalizeSelectedHookSlug(input.event, selected);
    const canonicalRef = `${input.event}/${slug}`;
    const entry = catalog.get(canonicalRef);
    if (!entry) {
      return {
        hooks: [],
        diagnostics: [
          {
            ref: canonicalRef,
            code: 'HOOK_NOT_FOUND',
            message: `Hook "${canonicalRef}" was not found under hooks/${input.event}/.`,
          },
        ],
      };
    }
    if (entry.hook.event !== input.event) {
      return {
        hooks: [],
        diagnostics: [
          {
            ref: canonicalRef,
            code: 'HOOK_EVENT_MISMATCH',
            message: `Hook "${canonicalRef}" declares event "${entry.hook.event}" but is placed under "${input.event}".`,
          },
        ],
      };
    }
    if (!entry.hook.enabled) {
      return { hooks: [], diagnostics: [] };
    }
    return {
      hooks: [
        {
          ref: canonicalRef,
          hook: entry.hook,
          scope: entry.scope,
          scopeRoot: entry.scopeRoot,
          absolutePath: entry.absolutePath,
        },
      ],
      diagnostics: [],
    };
  }

  private async loadRuntimePackCatalog(projectId: string | null): Promise<
    Map<
      string,
      {
        pack: DefinedHookPack;
        scope: DotAgentsHookScope;
        scopeRoot: string;
        absolutePath: string;
      }
    >
  > {
    const packs = new Map<
      string,
      {
        pack: DefinedHookPack;
        scope: DotAgentsHookScope;
        scopeRoot: string;
        absolutePath: string;
      }
    >();

    const roots: Array<{ scope: DotAgentsHookScope; root: string }> = [{ scope: 'user', root: this.userRoot() }];
    const projectRoot = await this.projectRoot(projectId);
    if (projectRoot) roots.push({ scope: 'project', root: projectRoot });

    // Project overrides user when pack slugs match
    for (const { scope, root } of roots) {
      const scanned = await this.scanPacks(root, scope, scope === 'project' ? projectId : null);
      for (const packItem of scanned) {
        if (packItem.definition?.trusted === false) continue;
        const mod = await importDotAgentsModule<{ default?: unknown }>(packItem.absolutePath).catch(() => null);
        if (!mod || !isDefinedHookPack(mod.default)) continue;
        packs.set(packItem.slug, {
          pack: mod.default,
          scope,
          scopeRoot: root,
          absolutePath: packItem.absolutePath,
        });
      }
    }
    return packs;
  }

  private async loadRuntimeCatalog(projectId: string | null): Promise<
    Map<
      string,
      {
        hook: AnyDefinedHook;
        scope: DotAgentsHookScope;
        scopeRoot: string;
        absolutePath: string;
      }
    >
  > {
    const hooks = new Map<
      string,
      {
        hook: AnyDefinedHook;
        scope: DotAgentsHookScope;
        scopeRoot: string;
        absolutePath: string;
      }
    >();

    const roots: Array<{ scope: DotAgentsHookScope; root: string }> = [{ scope: 'user', root: this.userRoot() }];
    const projectRoot = await this.projectRoot(projectId);
    if (projectRoot) roots.push({ scope: 'project', root: projectRoot });

    // Project overrides user when event/slug refs match
    for (const { scope, root } of roots) {
      const scanned = await this.scan(root, scope, scope === 'project' ? projectId : null);
      for (const hookItem of scanned.hooks) {
        if (hookItem.definition?.trusted === false) continue;
        const mod = await importDotAgentsModule<{ default?: unknown }>(hookItem.absolutePath).catch(() => null);
        if (!mod || !isDefinedHook(mod.default)) continue;
        hooks.set(hookItem.ref, {
          hook: mod.default,
          scope,
          scopeRoot: root,
          absolutePath: hookItem.absolutePath,
        });
      }
    }
    return hooks;
  }

  private async locateAgentFile(
    projectId: string | null,
    agentName: string,
  ): Promise<{
    agentSlug: string;
    agentPath: string;
    scope: DotAgentsHookScope;
  } | null> {
    const candidates = [agentName.trim(), toDotAgentsSlug(agentName)];
    const projectRoot = await this.projectRoot(projectId);
    const searchRoots: Array<{ scope: DotAgentsHookScope; root: string }> = [
      ...(projectRoot ? [{ scope: 'project' as const, root: projectRoot }] : []),
      { scope: 'user', root: this.userRoot() },
    ];
    for (const { scope, root } of searchRoots) {
      for (const slug of candidates) {
        if (!slug) continue;
        for (const filename of [DOTAGENTS_LAYOUT.agentFile, 'agent.md']) {
          const candidatePath = join(root, DOTAGENTS_LAYOUT.agentsDir, slug, filename);
          if (await this.exists(candidatePath)) {
            return { agentSlug: slug, agentPath: candidatePath, scope };
          }
        }
      }
    }
    return null;
  }

  /**
   * Scans ONLY canonical lifecycle event folders under `.agents/hooks/<event>/`.
   * Any loose `.ts` file directly inside `.agents/hooks/` is intentionally ignored.
   */
  private async scan(root: string, scope: DotAgentsHookScope, projectId: string | null): Promise<ScopedDotAgentsHooks> {
    if (scope === 'project') {
      await this.sdkSync?.cleanupLegacyAgentsSdkArtifacts(root).catch(() => undefined);
    }
    const hooksDirectory = join(root, DOTAGENTS_LAYOUT.hooksDir);
    const entries = await readdir(hooksDirectory, {
      withFileTypes: true,
    }).catch(() => []);
    const hooks: ScopedDotAgentsHook[] = [];

    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name.startsWith('_')) continue;
      const event = parseEventFolder(entry.name);
      if (!event) continue;

      const eventDir = join(hooksDirectory, event);
      const files = await readdir(eventDir, { withFileTypes: true }).catch(() => []);
      for (const file of files.sort((a, b) => a.name.localeCompare(b.name))) {
        if (!file.isFile() || !TS_FILE.test(file.name) || TEST_OR_TYPE_FILE.test(file.name) || file.name.startsWith('_') || file.name === 'index.ts') {
          continue;
        }
        const hook = await this.readHook(join(eventDir, file.name), root, scope, projectId, event, false);
        if (hook) hooks.push(hook);
      }
    }
    return { hooks, events: [...DOTAGENTS_HOOK_EVENTS] };
  }

  private async readHook(
    absolutePath: string,
    root: string,
    scope: DotAgentsHookScope,
    projectId: string | null,
    folderEvent: HookEventName,
    strictMismatch: boolean,
  ): Promise<ScopedDotAgentsHook | null> {
    const source = await readFile(absolutePath, 'utf8').catch(() => null);
    if (!source) return null;
    const slug = basename(absolutePath).replace(TS_FILE, '');
    const relativePath = join(DOTAGENTS_DIR, DOTAGENTS_LAYOUT.hooksDir, folderEvent, basename(absolutePath));
    const { linkKind, linkedFrom } = detectLinkMetadata(source);
    if (scope === 'project' && projectId && !strictMismatch) {
      const project = await this.projectTrustState(projectId);
      const trust = await isProjectDotAgentsSourceTrusted({ projectId, project, relativePath, source, linkKind });
      if (!trust.trusted) {
        const staticMeta = parseStaticDotAgentsHookMetadata(source, slug, folderEvent, trust.digest);
        if (!staticMeta) return null;
        return {
          slug,
          event: folderEvent,
          ref: `${folderEvent}/${slug}`,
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
        };
      }
    }
    const mod = await importDotAgentsModule<{ default?: unknown }>(absolutePath).catch(() => null);
    if (!mod || !isDefinedHook(mod.default)) return null;
    const defined = mod.default;
    if (defined.event !== folderEvent) {
      if (strictMismatch) {
        throw new BadRequestException(
          `HOOK_EVENT_FOLDER_MISMATCH:Hook "${defined.name}" declares event "${defined.event}" but is being saved inside folder "${folderEvent}".`,
        );
      }
      return null;
    }
    if (scope === 'project' && projectId && strictMismatch) {
      await recordTrustedDotAgentsDigest(projectId, relativePath, source);
    }
    return {
      slug,
      event: folderEvent,
      ref: `${folderEvent}/${slug}`,
      scope,
      projectId,
      scopeRoot: root,
      relativePath,
      absolutePath,
      overridesGlobal: false,
      overriddenByProject: false,
      linkKind,
      linkedFrom,
      definition: serializeHookMetadata(defined),
      source,
    };
  }

  private async projectTrustState(projectId: string | null): Promise<{ harnessSharingEnabled?: boolean | null; harnessAdoptionStatus?: string | null } | null> {
    if (!projectId || !this.dataSource) return null;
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

  private async scanPacks(root: string, scope: DotAgentsHookScope, projectId: string | null): Promise<ScopedDotAgentsHookPack[]> {
    if (scope === 'project') {
      await this.sdkSync?.cleanupLegacyAgentsSdkArtifacts(root).catch(() => undefined);
    }
    const hooksDirectory = join(root, DOTAGENTS_LAYOUT.hooksDir);
    const entries = await readdir(hooksDirectory, {
      withFileTypes: true,
    }).catch(() => []);
    const packs: ScopedDotAgentsHookPack[] = [];

    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name.startsWith('_')) continue;
      if (parseEventFolder(entry.name)) continue;
      const indexPath = join(hooksDirectory, entry.name, 'index.ts');
      if (!(await this.exists(indexPath))) continue;
      const pack = await this.readHookPack(indexPath, root, scope, projectId, entry.name);
      if (pack) packs.push(pack);
    }
    return packs;
  }

  private async readHookPack(
    absolutePath: string,
    root: string,
    scope: DotAgentsHookScope,
    projectId: string | null,
    packSlug: string,
  ): Promise<ScopedDotAgentsHookPack | null> {
    const source = await readFile(absolutePath, 'utf8').catch(() => null);
    if (!source) return null;
    const relativePath = join(DOTAGENTS_DIR, DOTAGENTS_LAYOUT.hooksDir, packSlug, 'index.ts');
    const { linkKind, linkedFrom } = detectLinkMetadata(source);
    if (scope === 'project' && projectId) {
      const project = await this.projectTrustState(projectId);
      const trust = await isProjectDotAgentsSourceTrusted({ projectId, project, relativePath, source, linkKind });
      if (!trust.trusted) {
        return {
          slug: packSlug,
          scope,
          projectId,
          scopeRoot: root,
          relativePath,
          absolutePath,
          overridesGlobal: false,
          overriddenByProject: false,
          linkKind,
          linkedFrom,
          definition: {
            name: packSlug,
            description: 'Untrusted project hook pack (awaiting trust approval)',
            version: '1.0.0',
            tags: [],
            enabled: false,
            trusted: false,
            trustDigest: trust.digest,
          },
          source,
          hooks: [],
        };
      }
    }
    const mod = await importDotAgentsModule<{ default?: unknown }>(absolutePath).catch(() => null);
    if (!mod || !isDefinedHookPack(mod.default)) return null;
    const defined = mod.default;

    const directory = dirname(absolutePath);
    const dirEntries = await readdir(directory, { withFileTypes: true }).catch(() => []);
    const siblingFiles = dirEntries
      .filter(
        (file) => file.isFile() && TS_FILE.test(file.name) && !TEST_OR_TYPE_FILE.test(file.name) && !file.name.startsWith('_') && file.name !== 'index.ts',
      )
      .sort((a, b) => a.name.localeCompare(b.name));

    const hooks: ScopedDotAgentsHook[] = [];
    for (const file of siblingFiles) {
      const hook = await this.readPackHook(join(directory, file.name), root, scope, projectId, packSlug);
      if (hook) hooks.push(hook);
    }

    // If the pack re-exports a global pack or defines hooks inline without sibling files, expose pack.hooks entries.
    if (hooks.length === 0 && defined.hooks.length > 0) {
      for (const hook of defined.hooks) {
        hooks.push({
          slug: hook.name,
          packSlug,
          event: hook.event,
          ref: `${packSlug}/${hook.name}`,
          scope,
          projectId,
          scopeRoot: root,
          relativePath: join(DOTAGENTS_DIR, DOTAGENTS_LAYOUT.hooksDir, packSlug, 'index.ts'),
          absolutePath,
          overridesGlobal: false,
          overriddenByProject: false,
          linkKind,
          linkedFrom,
          definition: serializeHookMetadata(hook),
          source,
        });
      }
    }

    return {
      slug: packSlug,
      scope,
      projectId,
      scopeRoot: root,
      relativePath: join(DOTAGENTS_DIR, DOTAGENTS_LAYOUT.hooksDir, packSlug, 'index.ts'),
      absolutePath,
      overridesGlobal: false,
      overriddenByProject: false,
      linkKind,
      linkedFrom,
      definition: serializeHookPackMetadata(defined, packSlug),
      source,
      hooks,
    };
  }

  private async readPackHook(
    absolutePath: string,
    root: string,
    scope: DotAgentsHookScope,
    projectId: string | null,
    packSlug: string,
  ): Promise<ScopedDotAgentsHook | null> {
    const source = await readFile(absolutePath, 'utf8').catch(() => null);
    if (!source) return null;
    const mod = await importDotAgentsModule<{ default?: unknown }>(absolutePath).catch(() => null);
    if (!mod || !isDefinedHook(mod.default)) return null;
    const defined = mod.default;
    const slug = basename(absolutePath).replace(TS_FILE, '');
    const { linkKind, linkedFrom } = detectLinkMetadata(source);
    return {
      slug,
      packSlug,
      event: defined.event,
      ref: `${packSlug}/${slug}`,
      scope,
      projectId,
      scopeRoot: root,
      relativePath: join(DOTAGENTS_DIR, DOTAGENTS_LAYOUT.hooksDir, packSlug, basename(absolutePath)),
      absolutePath,
      overridesGlobal: false,
      overriddenByProject: false,
      linkKind,
      linkedFrom,
      definition: serializeHookMetadata(defined),
      source,
    };
  }

  private async ensurePackIndexIncludesHook(
    indexPath: string,
    hookSlug: string,
    root: string,
    scope: DotAgentsHookScope,
    projectId: string | null,
    packSlug: string,
  ): Promise<void> {
    const existing = await readFile(indexPath, 'utf8').catch(() => null);
    if (!existing || REEXPORT_PATTERN.test(existing)) return;
    const escapedSlug = hookSlug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`from\\s+['"]\\./${escapedSlug}(?:\\.ts)?['"]`).test(existing)) return;

    const identifier = `hook_${hookSlug.replace(/[^a-zA-Z0-9_]/g, '_')}`;
    const importLine = `import ${identifier} from './${hookSlug}';`;
    let updated = existing;
    const lastImportMatch = [...existing.matchAll(/^import\s.+;?\s*$/gm)].pop();
    if (lastImportMatch && lastImportMatch.index !== undefined) {
      const insertAt = lastImportMatch.index + lastImportMatch[0].length;
      updated = `${existing.slice(0, insertAt)}\n${importLine}${existing.slice(insertAt)}`;
    } else {
      updated = `${importLine}\n${existing}`;
    }

    updated = updated.replace(/(hooks\s*:\s*\[)([\s\S]*?)(\])/, (_match, open: string, inner: string, close: string) => {
      const trimmed = inner.trim();
      if (!trimmed) return `${open}${identifier}${close}`;
      const needsComma = !trimmed.endsWith(',');
      return `${open}${inner.trimEnd()}${needsComma ? ',' : ''} ${identifier}${close}`;
    });

    await this.writeAtomically(indexPath, updated);
    const verified = await this.readHookPack(indexPath, root, scope, projectId, packSlug).catch(() => null);
    if (!verified) {
      await this.writeAtomically(indexPath, existing);
    }
  }

  private async removeHookFromPackIndex(indexPath: string, hookSlug: string): Promise<void> {
    const existing = await readFile(indexPath, 'utf8').catch(() => null);
    if (!existing || REEXPORT_PATTERN.test(existing)) return;
    const escapedSlug = hookSlug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const importRegex = new RegExp(`^import\\s+([A-Za-z_$][\\w$]*)\\s+from\\s+['"]\\./${escapedSlug}(?:\\.ts)?['"];?\\r?\\n?`, 'm');
    const match = importRegex.exec(existing);
    if (!match) return;
    const identifier = match[1];
    let updated = existing.replace(importRegex, '');
    updated = updated.replace(/(hooks\s*:\s*\[)([\s\S]*?)(\])/, (_full, open: string, inner: string, close: string) => {
      const items = inner
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0 && part !== identifier);
      return `${open}${items.join(', ')}${close}`;
    });
    await this.writeAtomically(indexPath, updated);
  }

  private assertPackSlug(value: string): void {
    this.assertSlug(value, 'hook_pack');
    if (parseEventFolder(value)) {
      throw new BadRequestException(`HOOK_PACK_SLUG_RESERVED:${value}`);
    }
  }

  private exists(path: string): Promise<boolean> {
    return access(path)
      .then(() => true)
      .catch(() => false);
  }

  private async rootFor(scope: DotAgentsHookScope, projectId: string | null): Promise<string> {
    if (scope === 'user') return this.userRoot();
    const root = await this.projectRoot(projectId);
    if (!root) throw new BadRequestException('PROJECT_ROOT_REQUIRED');
    return root;
  }

  private userRoot(): string {
    return resolveDotAgentsUserRoot();
  }

  private async projectRoot(projectId: string | null): Promise<string | null> {
    if (!projectId || !this.dataSource) return null;
    const project = await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: projectId as never });
    const dedicated = project?.harnessRepositoryPath?.trim();
    if (dedicated) return dedicated;
    const folder = project?.localFolderPath?.trim();
    return folder ? join(folder, DOTAGENTS_DIR) : null;
  }

  private async writeAtomically(path: string, content: string): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.tmp-${process.pid}-${Date.now()}`;
    await writeFile(temporary, content, 'utf8');
    await rename(temporary, path);
  }

  private assertSlug(value: string, label: string): void {
    if (!isValidDotAgentsSlug(value) && !isValidDotAgentsSlug(value.replaceAll('_', '-'))) {
      throw new BadRequestException(`INVALID_${label.toUpperCase()}_SLUG:${value}`);
    }
  }
}

function normalizeSelectedHookSlug(event: HookEventName, value: string): string {
  const trimmed = value.trim();
  const prefix = `${event}/`;
  return trimmed.startsWith(prefix) ? trimmed.slice(prefix.length) : trimmed;
}

function patchHookEnabledInSource(source: string, enabled: boolean): string | null {
  const defineMatch = /\bdefineHook\s*(?:<[\s\S]*?>)?\s*\(\s*\{/.exec(source);
  if (!defineMatch) return null;
  const braceEnd = defineMatch.index + defineMatch[0].length;
  const tail = source.slice(braceEnd);
  const runMatch = /\b(?:async\s+)?run\s*(?:\(|:)/.exec(tail);
  const headerSlice = runMatch ? tail.slice(0, runMatch.index) : tail;
  const restSlice = runMatch ? tail.slice(runMatch.index) : '';
  const enabledRegex = /(\benabled\s*:\s*)(true|false)\b/;
  if (enabledRegex.test(headerSlice)) {
    const updatedHeader = headerSlice.replace(enabledRegex, `$1${String(enabled)}`);
    return `${source.slice(0, braceEnd)}${updatedHeader}${restSlice}`;
  }
  return `${source.slice(0, braceEnd)}\n  enabled: ${String(enabled)},${tail}`;
}

function cleanModelsConfig(models: DotAgentsHookModelsConfig): DotAgentsHookModelsConfig | null {
  const entries = (['model', 'support', 'decisions', 'embeddings'] as const)
    .map((key) => [key, typeof models[key] === 'string' ? models[key].trim() : ''] as const)
    .filter(([, value]) => value.length > 0 && value !== 'inherit' && value !== 'default');
  if (entries.length === 0) return null;
  return Object.fromEntries(entries) as DotAgentsHookModelsConfig;
}

function formatModelsLiteral(models: DotAgentsHookModelsConfig): string {
  const lines = Object.entries(models).map(([key, value]) => `    ${key}: ${JSON.stringify(value)},`);
  return `models: {\n${lines.join('\n')}\n  }`;
}

function patchModelsInSource(source: string, callee: 'defineHook' | 'defineHookPack', models: DotAgentsHookModelsConfig | null): string | null {
  const defineRegex = new RegExp(`\\b${callee}\\s*(?:<[\\s\\S]*?>)?\\s*\\(\\s*\\{`);
  const defineMatch = defineRegex.exec(source);
  if (!defineMatch) return null;
  const braceEnd = defineMatch.index + defineMatch[0].length;
  const tail = source.slice(braceEnd);
  const stopMatch = callee === 'defineHook' ? /\b(?:async\s+)?run\s*(?:\(|:)/.exec(tail) : /\bhooks\s*:/.exec(tail);
  const headerSlice = stopMatch ? tail.slice(0, stopMatch.index) : tail;
  const restSlice = stopMatch ? tail.slice(stopMatch.index) : '';
  const modelsRegex = /\n?[ \t]*models\s*:\s*\{[\s\S]*?\},?/;

  if (modelsRegex.test(headerSlice)) {
    const replacement = models ? `\n  ${formatModelsLiteral(models)},` : '';
    const updatedHeader = headerSlice.replace(modelsRegex, replacement);
    return `${source.slice(0, braceEnd)}${updatedHeader}${restSlice}`;
  }
  if (!models) return source;
  return `${source.slice(0, braceEnd)}\n  ${formatModelsLiteral(models)},${tail}`;
}

/**
 * Clones the reference hooks and hook packs from `~/.agents/hooks/` physically
 * into `{projectAgentsRoot}/hooks/` so `./.agents/hooks/` is self-contained and
 * portable across harnesses beyond Lilka (literal file copies — never re-exports).
 */
export async function cloneGlobalHooksDirectory(
  userAgentsRoot: string,
  projectAgentsRoot: string,
  options: { overwriteExisting?: boolean } = {},
): Promise<{ packs: number; files: number }> {
  const sourceRoot = resolve(userAgentsRoot, DOTAGENTS_LAYOUT.hooksDir);
  const targetRoot = resolve(projectAgentsRoot, DOTAGENTS_LAYOUT.hooksDir);
  if (sourceRoot === targetRoot) return { packs: 0, files: 0 };

  const entries = await readdir(sourceRoot, { withFileTypes: true }).catch(() => []);
  let packs = 0;
  let files = 0;

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name.startsWith('_')) continue;
    const srcDir = join(sourceRoot, entry.name);
    const dstDir = join(targetRoot, entry.name);
    const copied = await copyHookDirectoryFiles(srcDir, dstDir, Boolean(options.overwriteExisting));
    if (copied > 0) {
      packs += 1;
      files += copied;
    }
  }

  return { packs, files };
}

async function copyHookDirectoryFiles(srcDir: string, dstDir: string, overwriteExisting: boolean): Promise<number> {
  const entries = await readdir(srcDir, { withFileTypes: true }).catch(() => []);
  let copied = 0;
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const srcPath = join(srcDir, entry.name);
    const dstPath = join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copied += await copyHookDirectoryFiles(srcPath, dstPath, overwriteExisting);
      continue;
    }
    if (!entry.isFile() || !/\.(?:ts|mts|js|mjs|md|json)$/i.test(entry.name)) continue;
    if (!overwriteExisting) {
      const alreadyExists = await access(dstPath)
        .then(() => true)
        .catch(() => false);
      if (alreadyExists) continue;
    }
    await mkdir(dstDir, { recursive: true });
    await copyFile(srcPath, dstPath);
    copied += 1;
  }
  return copied;
}
