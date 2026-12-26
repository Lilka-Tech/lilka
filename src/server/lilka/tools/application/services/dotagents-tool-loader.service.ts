import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DotAgentsRuntimeContextFactory } from '@/server/lilka/models/application/services/dotagents-runtime-context.factory';
import { RemoteGitBranchService } from '@/server/lilka/projects/remote-branches/domain/services/remote-git-branch.service';
import {
  DOTAGENTS_DIR,
  DOTAGENTS_LAYOUT,
  DotAgentsSdkSyncService,
  importDotAgentsModule,
  invalidateDotAgentsPackModules,
  PRIVILEGED_PROJECT_TOOL_CAPABILITIES,
  registerDotAgentsModuleResolver,
} from '@/server/shared/dotagents';
import { isAsyncGeneratorFunction } from '@/server/shared/helpers/async-iterable.helper';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import {
  type AnyDefinedTool,
  type DotAgentsActor,
  type DotAgentsContext,
  type DotAgentsModelsConfig,
  isDefinedTool,
  isDefinedToolPack,
} from '@/shared/dotagents-sdk';
import { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import type { ToolDefinition, ToolExecutionScope } from '../../domain/types/tool.types';
import { DotAgentsCapabilityService } from './dotagents-capability.service';
import { DotAgentsScriptRunnerService } from './dotagents-script-runner.service';
import { DotAgentsToolFilesService, type ScopedDotAgentsTool, type ScopedDotAgentsToolPack } from './dotagents-tool-files.service';
import { TranscriptionService, type WhisperModel } from './transcription.service';

export interface ProjectToolDefinitionsLoadResult {
  changed: boolean;
  fingerprint: string | null;
  tools: Map<string, ToolDefinition>;
}

const MAX_FINGERPRINT_DEPTH = 4;
const PROJECT_TOOLS_RECHECK_TTL_MS = 1_500;
const FAST_STAT_MAX_ENTRIES = 16;

interface TrackedPathStat {
  path: string;
  ino: bigint;
  mtimeNs: bigint;
  size: bigint;
  isDirectory: boolean;
}

interface CachedProjectTools {
  fingerprint: string;
  scopeRoot: string | null;
  tools: Map<string, ToolDefinition>;
  checkedAt: number;
  toolsDir: string | null;
  trackedEntries: readonly TrackedPathStat[];
}

interface CachedProjectRoot {
  resolved: boolean;
  root: string | null;
  cachedAt: number;
}

/**
 * Registers TS-first DotAgents tools (`defineTool(...)` / `defineToolPack(...)`)
 * into the runtime registry and loads project-linked tools on demand.
 *
 * Every tool receives the exact same agnostic `DotAgentsContext` (required
 * `model`, optional `supportModel`, optional `decisions`, uniform `actor`,
 * `workspace`, `session`, and narrowed `host` capabilities), whether called by
 * a primary agent or a nested subagent, in-process or in an isolated sandbox.
 */
@Injectable()
export class DotAgentsToolLoaderService {
  private readonly projectToolsCache = new Map<string, CachedProjectTools>();
  private readonly projectRootCache = new Map<string, CachedProjectRoot>();
  private readonly inFlightProjectLoads = new Map<string, Promise<{ tools: Map<string, ToolDefinition>; scopeRoot: string | null; failed: boolean }>>();
  private readonly inFlightProjectChecks = new Map<string, Promise<ProjectToolDefinitionsLoadResult>>();

  constructor(
    @InjectPinoLogger(DotAgentsToolLoaderService.name) private readonly logger: PinoLogger,
    private readonly files: DotAgentsToolFilesService,
    private readonly runner: DotAgentsScriptRunnerService,
    private readonly registry: ToolRegistryContract,
    private readonly capabilities: DotAgentsCapabilityService,
    @Optional() private readonly contextFactory?: DotAgentsRuntimeContextFactory,
    @Optional() private readonly sdkSync?: DotAgentsSdkSyncService,
    @Optional() private readonly remoteGitBranches?: RemoteGitBranchService,
    @Optional() private readonly transcriptionService?: TranscriptionService,
  ) {}

  async loadUserScriptTools(): Promise<{ loaded: string[]; skipped: string[] }> {
    await this.sdkSync?.syncUserSdk();
    registerDotAgentsModuleResolver();

    const loaded: string[] = [];
    const skipped: string[] = [];
    const catalog = await this.files.listGlobalCatalog().catch((error: unknown) => {
      this.logger.warn(`Could not read global DotAgents tools: ${error instanceof Error ? error.message : String(error)}`);
      return { tools: [], packs: [] };
    });

    const packModelsBySlug = indexPackModels(catalog.packs);
    const packTagsBySlug = indexPackTags(catalog.packs);
    for (const item of catalog.tools) {
      const definition = await this.toToolDefinition(item, packModelsBySlug.get(item.packSlug), packTagsBySlug.get(item.packSlug));
      if (!definition || this.registry.get(definition.name)) {
        skipped.push(definition?.name ?? item.slug);
        continue;
      }
      this.registry.register(definition.name, definition);
      loaded.push(definition.name);
    }
    if (loaded.length > 0) this.logger.info(`Loaded DotAgents TS tools: ${loaded.join(', ')}`);
    return { loaded, skipped };
  }

  /**
   * Loads all tools explicitly linked or authored inside `{project}/.agents/tools/`.
   * Uses a lightweight directory fingerprint cache (`readdir` + `stat`) so repeated
   * mid-turn checks return in sub-millisecond when nothing changed on disk.
   */
  async loadProjectToolDefinitions(projectId: string): Promise<Map<string, ToolDefinition>> {
    const { tools } = await this.loadProjectToolDefinitionsIfChanged(projectId);
    return tools;
  }

  /**
   * Invalidates cached project tool definitions and resolved agents roots.
   * Call after explicit project tool mutations or forced refreshes.
   */
  invalidateProjectToolsCache(projectId?: string): void {
    if (projectId) {
      this.projectToolsCache.delete(projectId);
      this.projectRootCache.delete(projectId);
      return;
    }
    this.projectToolsCache.clear();
    this.projectRootCache.clear();
  }

  /**
   * Checks the `{projectRoot}/.agents/tools/` directory fingerprint and reloads
   * project tool definitions only when files were added, edited, or deleted.
   * Coalesces concurrent checks and debounces large-directory walks and root
   * lookups within `PROJECT_TOOLS_RECHECK_TTL_MS`.
   */
  async loadProjectToolDefinitionsIfChanged(
    projectId: string,
    previousFingerprint?: string | null,
    options?: { forceRefresh?: boolean },
  ): Promise<ProjectToolDefinitionsLoadResult> {
    const forceRefresh = options?.forceRefresh === true;
    const cached = this.projectToolsCache.get(projectId);
    if (!forceRefresh && cached) {
      const fastHit = await this.tryFastCacheHit(projectId, cached, previousFingerprint);
      if (fastHit) return fastHit;
    }

    const checkKey = `${projectId}:${previousFingerprint ?? ''}:${forceRefresh ? '1' : '0'}`;
    let pending = this.inFlightProjectChecks.get(checkKey);
    if (!pending) {
      pending = this.refreshProjectToolDefinitions(projectId, previousFingerprint, forceRefresh).finally(() => {
        this.inFlightProjectChecks.delete(checkKey);
      });
      this.inFlightProjectChecks.set(checkKey, pending);
    }
    const result = await pending;
    return { ...result, tools: new Map(result.tools) };
  }

  private async tryFastCacheHit(
    projectId: string,
    cached: CachedProjectTools,
    previousFingerprint?: string | null,
  ): Promise<ProjectToolDefinitionsLoadResult | null> {
    const now = Date.now();
    const withinTtl = now - cached.checkedAt < PROJECT_TOOLS_RECHECK_TTL_MS;
    if (withinTtl && cached.trackedEntries.length > FAST_STAT_MAX_ENTRIES) {
      return {
        changed: previousFingerprint !== cached.fingerprint,
        fingerprint: cached.fingerprint,
        tools: new Map(cached.tools),
      };
    }
    if (!withinTtl) {
      const resolved = await this.resolveProjectAgentsRootCached(projectId, false);
      const effectiveRoot = resolved.resolved ? resolved.root : cached.scopeRoot;
      if (effectiveRoot !== cached.scopeRoot) return null;
    }
    if (await isCachedProjectToolsUnchanged(cached)) {
      cached.checkedAt = now;
      return {
        changed: previousFingerprint !== cached.fingerprint,
        fingerprint: cached.fingerprint,
        tools: new Map(cached.tools),
      };
    }
    return null;
  }

  private async refreshProjectToolDefinitions(
    projectId: string,
    previousFingerprint: string | null | undefined,
    forceRefresh: boolean,
  ): Promise<ProjectToolDefinitionsLoadResult> {
    const resolved = await this.resolveProjectAgentsRootCached(projectId, forceRefresh);
    const cached = this.projectToolsCache.get(projectId);
    const effectiveRoot = resolved.resolved ? resolved.root : cached ? cached.scopeRoot : null;

    if (!resolved.resolved && effectiveRoot === null) {
      return this.loadProjectToolsWithoutFingerprint(projectId, previousFingerprint);
    }

    const snapshot = await this.snapshotForAgentsRoot(effectiveRoot);
    if (!forceRefresh && cached && cached.fingerprint === snapshot.fingerprint) {
      return this.refreshUnchangedCacheEntry(cached, snapshot, previousFingerprint);
    }

    if (cached) {
      invalidateDotAgentsPackModules();
    }

    const scanResult = await this.runCoalescedProjectScan(projectId, snapshot.fingerprint);
    return this.commitProjectToolsScan(projectId, effectiveRoot, snapshot, scanResult);
  }

  private refreshUnchangedCacheEntry(
    cached: CachedProjectTools,
    snapshot: ToolsDirectorySnapshot,
    previousFingerprint: string | null | undefined,
  ): ProjectToolDefinitionsLoadResult {
    cached.checkedAt = Date.now();
    cached.toolsDir = snapshot.toolsDir;
    cached.trackedEntries = snapshot.trackedEntries;
    return {
      changed: previousFingerprint !== snapshot.fingerprint,
      fingerprint: snapshot.fingerprint,
      tools: new Map(cached.tools),
    };
  }

  private async loadProjectToolsWithoutFingerprint(projectId: string, previousFingerprint?: string | null): Promise<ProjectToolDefinitionsLoadResult> {
    const { tools, scopeRoot, failed } = await this.scanProjectToolDefinitions(projectId);
    if (!failed && scopeRoot) {
      const snapshot = await this.snapshotForAgentsRoot(scopeRoot);
      this.projectToolsCache.set(projectId, {
        fingerprint: snapshot.fingerprint,
        scopeRoot,
        tools,
        checkedAt: Date.now(),
        toolsDir: snapshot.toolsDir,
        trackedEntries: snapshot.trackedEntries,
      });
      return { changed: previousFingerprint !== snapshot.fingerprint, fingerprint: snapshot.fingerprint, tools: new Map(tools) };
    }
    return { changed: true, fingerprint: null, tools: new Map(tools) };
  }

  private async runCoalescedProjectScan(
    projectId: string,
    fingerprint: string,
  ): Promise<{ tools: Map<string, ToolDefinition>; scopeRoot: string | null; failed: boolean }> {
    const loadKey = `${projectId}:${fingerprint}`;
    let pending = this.inFlightProjectLoads.get(loadKey);
    if (!pending) {
      pending = this.scanProjectToolDefinitions(projectId).finally(() => {
        this.inFlightProjectLoads.delete(loadKey);
      });
      this.inFlightProjectLoads.set(loadKey, pending);
    }
    return await pending;
  }

  private async commitProjectToolsScan(
    projectId: string,
    effectiveRoot: string | null,
    snapshot: ToolsDirectorySnapshot,
    scanResult: { tools: Map<string, ToolDefinition>; scopeRoot: string | null; failed: boolean },
  ): Promise<ProjectToolDefinitionsLoadResult> {
    const { tools, scopeRoot, failed } = scanResult;
    if (failed) {
      return { changed: true, fingerprint: null, tools: new Map(tools) };
    }
    const actualRoot = scopeRoot ?? effectiveRoot;
    const actualSnapshot = actualRoot === effectiveRoot ? snapshot : await this.snapshotForAgentsRoot(actualRoot);
    this.projectToolsCache.set(projectId, {
      fingerprint: actualSnapshot.fingerprint,
      scopeRoot: actualRoot,
      tools,
      checkedAt: Date.now(),
      toolsDir: actualSnapshot.toolsDir,
      trackedEntries: actualSnapshot.trackedEntries,
    });
    return { changed: true, fingerprint: actualSnapshot.fingerprint, tools: new Map(tools) };
  }

  private async scanProjectToolDefinitions(projectId: string): Promise<{ tools: Map<string, ToolDefinition>; scopeRoot: string | null; failed: boolean }> {
    registerDotAgentsModuleResolver();
    const map = new Map<string, ToolDefinition>();
    let failed = false;
    const project = await this.files.listProjectTools(projectId).catch((error: unknown) => {
      failed = true;
      this.logger.warn(`Could not read project DotAgents tools (${projectId}): ${error instanceof Error ? error.message : String(error)}`);
      return { tools: [], packs: [] };
    });

    const scopeRoot = project.tools[0]?.scopeRoot ?? project.packs[0]?.scopeRoot ?? null;
    const packModelsBySlug = indexPackModels(project.packs);
    const packTagsBySlug = indexPackTags(project.packs);
    for (const item of project.tools) {
      const definition = await this.toToolDefinition(item, packModelsBySlug.get(item.packSlug), packTagsBySlug.get(item.packSlug));
      if (definition) map.set(definition.name, definition);
    }
    return { tools: map, scopeRoot, failed };
  }

  private async resolveProjectAgentsRootCached(projectId: string, forceRefresh: boolean): Promise<{ resolved: boolean; root: string | null }> {
    const now = Date.now();
    const cached = this.projectRootCache.get(projectId);
    if (!forceRefresh && cached && now - cached.cachedAt < PROJECT_TOOLS_RECHECK_TTL_MS) {
      return { resolved: cached.resolved, root: cached.root };
    }
    const resolved = await this.resolveProjectAgentsRoot(projectId);
    if (resolved.resolved) {
      this.projectRootCache.set(projectId, { resolved: true, root: resolved.root, cachedAt: now });
    }
    return resolved;
  }

  private async resolveProjectAgentsRoot(projectId: string): Promise<{ resolved: true; root: string | null } | { resolved: false; root: null }> {
    if (typeof this.files.projectAgentsRoot === 'function') {
      const root = await this.files.projectAgentsRoot(projectId).catch(() => undefined);
      if (root !== undefined) {
        return { resolved: true, root };
      }
    }
    if (typeof this.files.projectWorkspaceRoot === 'function') {
      const workspaceRoot = await this.files.projectWorkspaceRoot(projectId).catch(() => null);
      if (workspaceRoot?.trim()) {
        return { resolved: true, root: join(workspaceRoot.trim(), DOTAGENTS_DIR) };
      }
    }
    return { resolved: false, root: null };
  }

  private async snapshotForAgentsRoot(agentsRoot: string | null): Promise<ToolsDirectorySnapshot> {
    if (!agentsRoot) return { fingerprint: 'no-root', toolsDir: null, trackedEntries: [] };
    const toolsDir = join(agentsRoot, DOTAGENTS_LAYOUT.toolsDir);
    const { digest, trackedEntries } = await computeToolsDirectoryFingerprint(toolsDir);
    return { fingerprint: `${toolsDir}|${digest}`, toolsDir, trackedEntries };
  }

  private async toToolDefinition(
    item: ScopedDotAgentsTool,
    packModels?: DotAgentsModelsConfig | null,
    packTags?: readonly string[],
  ): Promise<ToolDefinition | null> {
    const mod = await importDotAgentsModule<{ default?: unknown }>(item.absolutePath).catch((error: unknown) => {
      this.logger.warn(`Failed to import DotAgents tool ${item.relativePath}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    });
    const tool = extractDefinedTool(mod?.default, item.slug);
    if (!tool) return null;

    const base = buildBaseToolDefinition(tool, item, packTags);
    const mergedModels = mergeDotAgentsModels(packModels, tool.models);
    if (tool.runtime === 'in-process') {
      return this.wrapInProcess(base, tool, item, mergedModels);
    }
    return this.wrapSandbox(base, tool, item, mergedModels);
  }

  private wrapInProcess(
    base: Omit<ToolDefinition, 'execute'>,
    tool: AnyDefinedTool,
    item: ScopedDotAgentsTool,
    mergedModels: DotAgentsModelsConfig | null,
  ): ToolDefinition {
    const capabilities =
      item.scope === 'project' && item.linkKind !== 'reexport'
        ? tool.capabilities.filter((cap) => !PRIVILEGED_PROJECT_TOOL_CAPABILITIES.has(cap))
        : [...tool.capabilities];
    const lightweightOnly = capabilities.length === 0 && !mergedModels && !toolUsesRuntimeModelContext(tool, item.source);
    const streaming = isAsyncGeneratorFunction(tool.execute);
    const execute = (args: unknown, optionsOrSignal?: unknown, scope?: ToolExecutionScope) => {
      const { abortSignal, toolCallId } = normalizeCallOptions(optionsOrSignal);
      const parsedArgs = parseToolInput(tool.input, args ?? {});
      const ctxPromise = this.buildContext(item, capabilities, scope, mergedModels, abortSignal, toolCallId, lightweightOnly);
      if (streaming) {
        const generator = tool.execute as unknown as (input: unknown, ctx: unknown) => AsyncGenerator<unknown>;
        return (async function* () {
          yield* generator(parsedArgs, await ctxPromise);
        })();
      }
      return ctxPromise.then((ctx) => tool.execute(parsedArgs, ctx as never));
    };
    return {
      ...base,
      ...(streaming ? { streaming: true } : {}),
      execute: execute as NonNullable<ToolDefinition['execute']>,
    };
  }

  private wrapSandbox(
    base: Omit<ToolDefinition, 'execute'>,
    tool: AnyDefinedTool,
    item: ScopedDotAgentsTool,
    mergedModels: DotAgentsModelsConfig | null,
  ): ToolDefinition {
    const lightweightOnly = !mergedModels && !toolUsesRuntimeModelContext(tool, item.source);
    return {
      ...base,
      execute: async (args, optionsOrSignal, scope) => {
        const { abortSignal, toolCallId } = normalizeCallOptions(optionsOrSignal);
        const parsedArgs = parseToolInput(tool.input, args ?? {});
        const dotAgentsContext = await this.buildContext(item, [], scope, mergedModels, abortSignal, toolCallId, lightweightOnly);
        return this.runner.execute({
          modulePath: item.absolutePath,
          args: parsedArgs,
          dotAgentsContext,
          timeoutMs: tool.timeoutMs,
          maxOutputBytes: tool.maxOutputBytes,
          env: [...tool.env],
          abortSignal,
        });
      },
    };
  }

  private async buildContext(
    item: ScopedDotAgentsTool,
    capabilities: string[],
    scope: ToolExecutionScope | undefined,
    mergedModels: DotAgentsModelsConfig | null,
    abortSignal?: AbortSignal,
    toolCallId?: string,
    lightweightOnly = false,
  ): Promise<DotAgentsContext<Record<string, unknown>>> {
    const projectRoot = await this.resolveExecutionRoot(scope);
    const host = capabilities.length > 0 ? this.capabilities.build(capabilities, scope) : {};
    const actor = resolveScopeActor(scope);

    if (!this.contextFactory || lightweightOnly) {
      return buildLightweightDotAgentsContext(item, host, actor, projectRoot, scope, abortSignal, toolCallId);
    }

    const session = resolveScopeSession(scope, toolCallId);
    const identity = resolveScopeIdentity(scope, item);
    return this.contextFactory.build({
      ...identity,
      ...session,
      projectRoot,
      agentsRoot: item.scopeRoot,
      cwd: projectRoot,
      signal: abortSignal,
      ...resolveScopeModels(scope),
      models: mergedModels,
      ...this.buildLocalWhisperOption(projectRoot),
      actor,
      host,
    });
  }

  private buildLocalWhisperOption(projectRoot: string | null) {
    const localTranscription = this.transcriptionService;
    if (!localTranscription) return {};
    return {
      runLocalWhisper: async (req: { path: string; model: string; language?: string }) =>
        await localTranscription.transcribeAudio({
          path: req.path,
          model: req.model as WhisperModel,
          language: req.language,
          projectRoot: projectRoot ?? undefined,
        }),
    };
  }

  private async resolveExecutionRoot(scope: ToolExecutionScope | undefined): Promise<string | null> {
    const resolvedByScope = await scope?.resolveWorkspaceRoot?.();
    if (resolvedByScope?.trim()) return resolvedByScope.trim();
    const remoteCheckout = await this.remoteGitBranches?.resolveActiveCheckoutPath(scope);
    if (remoteCheckout?.trim()) return remoteCheckout.trim();
    if (scope?.workspacePath?.trim()) return scope.workspacePath.trim();
    return this.files.projectWorkspaceRoot(scope?.projectId ?? null);
  }
}

const INTERNAL_SCOPE_ARG_KEYS = new Set(['__activeProjectId', '__activeAgentId', '__activeConversationId', '__activeTaskId', '__activeMemoryPrincipal']);

function stripInternalScopeArgs(rawArgs: unknown): unknown {
  if (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs)) return rawArgs;
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rawArgs as Record<string, unknown>)) {
    if (!INTERNAL_SCOPE_ARG_KEYS.has(key)) cleaned[key] = value;
  }
  return cleaned;
}

function parseToolInput(inputSchema: unknown, rawArgs: unknown): unknown {
  const parser = inputSchema as { parse?: (value: unknown) => unknown } | null | undefined;
  return typeof parser?.parse === 'function' ? parser.parse(stripInternalScopeArgs(rawArgs)) : rawArgs;
}

function extractDefinedTool(exported: unknown, slug: string): AnyDefinedTool | null {
  if (isDefinedTool(exported)) return exported;
  if (isDefinedToolPack(exported)) {
    return exported.tools.find((candidate) => candidate.name === slug) ?? null;
  }
  return null;
}

function buildBaseToolDefinition(tool: AnyDefinedTool, item: ScopedDotAgentsTool, packTags?: readonly string[]): Omit<ToolDefinition, 'execute'> {
  const base: Omit<ToolDefinition, 'execute'> = {
    name: tool.name,
    description: tool.description,
    group: tool.pack ?? item.packSlug ?? 'custom_tools',
    parametersSchema: tool.parametersJsonSchema as ToolDefinition['parametersSchema'],
    readOnly: tool.readOnly,
    dotAgentsManaged: true,
  };
  applyOptionalToolMetadata(base, tool, item, packTags);
  return base;
}

function applyOptionalToolMetadata(base: Omit<ToolDefinition, 'execute'>, tool: AnyDefinedTool, item: ScopedDotAgentsTool, packTags?: readonly string[]): void {
  const tags = mergeUniqueStrings(packTags, tool.tags, extractStringList(item.definition?.tags));
  const aliases = mergeUniqueStrings(extractStringList((tool as { aliases?: unknown }).aliases), extractStringList(item.definition?.aliases));
  if (tags.length > 0) base.tags = tags;
  if (aliases.length > 0) base.aliases = aliases;
  if (tool.directExpose) base.directExpose = true;
  if (tool.toModelOutput) base.toModelOutput = tool.toModelOutput as NonNullable<ToolDefinition['toModelOutput']>;
}

function indexPackModels(packs: readonly ScopedDotAgentsToolPack[]): Map<string, DotAgentsModelsConfig> {
  const map = new Map<string, DotAgentsModelsConfig>();
  for (const pack of packs) {
    const models = pack.definition?.models;
    if (models && typeof models === 'object' && !Array.isArray(models)) {
      map.set(pack.slug, models as DotAgentsModelsConfig);
    }
  }
  return map;
}

function indexPackTags(packs: readonly ScopedDotAgentsToolPack[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const pack of packs) {
    const tags = extractStringList(pack.definition?.tags);
    if (tags.length > 0) map.set(pack.slug, tags);
  }
  return map;
}

function extractStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (trimmed) result.push(trimmed);
  }
  return result;
}

function mergeUniqueStrings(...lists: ReadonlyArray<readonly string[] | undefined>): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const list of lists) {
    if (!list) continue;
    for (const item of list) {
      const trimmed = item.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      merged.push(trimmed);
    }
  }
  return merged;
}

function mergeDotAgentsModels(packModels?: DotAgentsModelsConfig | null, toolModels?: DotAgentsModelsConfig | null): DotAgentsModelsConfig | null {
  if (!packModels && !toolModels) return null;
  return {
    ...(packModels ?? {}),
    ...(toolModels ?? {}),
  };
}

function normalizeCallOptions(value: unknown): { abortSignal?: AbortSignal; toolCallId?: string } {
  if (value instanceof AbortSignal) return { abortSignal: value };
  if (value && typeof value === 'object') {
    const record = value as { abortSignal?: unknown; toolCallId?: unknown };
    return {
      abortSignal: record.abortSignal instanceof AbortSignal ? record.abortSignal : undefined,
      toolCallId: typeof record.toolCallId === 'string' ? record.toolCallId : undefined,
    };
  }
  return {};
}

interface ToolsDirectorySnapshot {
  fingerprint: string;
  toolsDir: string | null;
  trackedEntries: readonly TrackedPathStat[];
}

const RUNTIME_MODEL_SLOTS = 'model|supportModel|decisions|embeddings|transcription|image|vision|audio|audioInput|video|videoInput';
const RUNTIME_MODEL_ACCESS_RE = new RegExp(
  `\\b(?:ctx|context)\\s*(?:\\?\\.)?\\.\\s*(?:${RUNTIME_MODEL_SLOTS}|dotagents)\\b|\\{\\s*[^}]*\\b(?:${RUNTIME_MODEL_SLOTS})\\b[^}]*\\}\\s*=\\s*(?:ctx|context)\\b`,
);
const DESTRUCTURED_SECOND_PARAM_MODEL_RE = new RegExp(`^[^(]*\\(\\s*[^,)]+,\\s*\\{[^}]*\\b(?:${RUNTIME_MODEL_SLOTS})\\b`);

const UNAVAILABLE_MODEL_CLIENT = {
  id: 'unavailable',
  provider: 'unavailable',
  generateText: async () => {
    throw new Error('DOTAGENTS_MODEL_UNAVAILABLE');
  },
  generateObject: async () => {
    throw new Error('DOTAGENTS_MODEL_UNAVAILABLE');
  },
};

const NOOP_LOGGER = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

function resolveSubagentActorFields(subagent: ToolExecutionScope['subagent']): { kind: 'agent' | 'subagent'; depth: number; role?: string } {
  if (!subagent) return { kind: 'agent', depth: 0 };
  const depth = subagent.currentDepth ?? 0;
  const kind = subagent.hasParentConversation || depth > 0 ? 'subagent' : 'agent';
  return subagent.role ? { kind, depth, role: subagent.role } : { kind, depth };
}

function resolveScopeActor(scope: ToolExecutionScope | undefined): DotAgentsActor {
  if (!scope) return { kind: 'agent', id: 'anonymous', name: 'agent', depth: 0 };
  if (scope.actor) return scope.actor;
  return {
    ...resolveSubagentActorFields(scope.subagent),
    id: scope.agentId ?? 'anonymous',
    name: scope.agentName ?? 'agent',
  };
}

function resolveScopeSession(scope: ToolExecutionScope | undefined, toolCallId?: string) {
  if (!scope) {
    return { conversationId: null, taskId: null, runId: null, principal: null, toolCallId };
  }
  const subagentRunId = scope.subagent ? (scope.subagent.generationRunId ?? null) : null;
  return {
    conversationId: scope.conversationId ?? null,
    taskId: scope.taskId ?? null,
    runId: scope.runId ?? subagentRunId,
    principal: scope.memoryPrincipal ?? null,
    toolCallId,
  };
}

function resolveScopeIdentity(scope: ToolExecutionScope | undefined, item: ScopedDotAgentsTool) {
  if (!scope) {
    return { projectId: item.projectId ?? null, agentId: null, agentName: null };
  }
  return {
    projectId: scope.projectId ?? item.projectId ?? null,
    agentId: scope.agentId ?? null,
    agentName: scope.agentName ?? null,
  };
}

function resolveScopeModels(scope: ToolExecutionScope | undefined) {
  if (!scope) {
    return { activeModel: null, supportModel: null, agentModels: null };
  }
  return {
    activeModel: scope.activeModel ?? null,
    supportModel: scope.supportModel ?? null,
    agentModels: scope.agentModels ?? null,
  };
}

function buildLightweightDotAgentsContext(
  item: ScopedDotAgentsTool,
  host: Record<string, unknown>,
  actor: DotAgentsActor,
  projectRoot: string | null,
  scope: ToolExecutionScope | undefined,
  abortSignal?: AbortSignal,
  toolCallId?: string,
): DotAgentsContext<Record<string, unknown>> {
  const { projectId } = resolveScopeIdentity(scope, item);
  return {
    actor,
    workspace: {
      projectId,
      projectRoot,
      agentsRoot: item.scopeRoot,
      globalAgentsRoot: resolveDotAgentsUserRoot(),
      cwd: projectRoot,
    },
    session: resolveScopeSession(scope, toolCallId),
    model: UNAVAILABLE_MODEL_CLIENT,
    host,
    signal: abortSignal,
    log: NOOP_LOGGER,
  };
}

function usesCustomContextParamModel(fnSource: string): boolean {
  const paramMatch = /^[^(]*\(\s*[^,)]+,\s*([A-Za-z_$][\w$]*)/.exec(fnSource);
  if (!paramMatch) return false;
  const paramName = paramMatch[1];
  if (paramName === 'ctx' || paramName === 'context') return false;
  return new RegExp(`\\b${paramName}\\s*(?:\\?\\.)?\\.\\s*(?:${RUNTIME_MODEL_SLOTS})\\b`).test(fnSource);
}

function toolUsesRuntimeModelContext(tool: AnyDefinedTool, source: string | undefined): boolean {
  const fnSource = tool.execute.toString();
  if (RUNTIME_MODEL_ACCESS_RE.test(fnSource) || DESTRUCTURED_SECOND_PARAM_MODEL_RE.test(fnSource) || usesCustomContextParamModel(fnSource)) {
    return true;
  }
  return Boolean(source && RUNTIME_MODEL_ACCESS_RE.test(source));
}

async function matchesTrackedStat(entry: TrackedPathStat): Promise<boolean> {
  const info = await stat(entry.path, { bigint: true }).catch(() => null);
  if (!info || info.isDirectory() !== entry.isDirectory) return false;
  if (info.ino !== entry.ino || info.mtimeNs !== entry.mtimeNs) return false;
  return entry.isDirectory || info.size === entry.size;
}

async function isCachedProjectToolsUnchanged(cached: CachedProjectTools): Promise<boolean> {
  if (!cached.toolsDir) return true;
  if (cached.trackedEntries.length === 0) {
    const info = await stat(cached.toolsDir, { bigint: true }).catch(() => null);
    return info === null;
  }
  const checks = await Promise.all(cached.trackedEntries.map(matchesTrackedStat));
  return checks.every(Boolean);
}

async function computeToolsDirectoryFingerprint(rootDir: string): Promise<{ digest: string; trackedEntries: TrackedPathStat[] }> {
  const entries: string[] = [];
  const trackedEntries: TrackedPathStat[] = [];

  const rootInfo = await stat(rootDir, { bigint: true }).catch(() => null);
  if (rootInfo?.isDirectory()) {
    trackedEntries.push({ path: rootDir, ino: rootInfo.ino, mtimeNs: rootInfo.mtimeNs, size: rootInfo.size, isDirectory: true });
  }

  const walk = async (dir: string, relPrefix: string, depth: number): Promise<void> => {
    if (depth > MAX_FINGERPRINT_DEPTH) return;
    const dirents = await readdir(dir, { withFileTypes: true }).catch(() => null);
    if (!dirents) {
      if (depth === 0) entries.push('missing');
      return;
    }
    dirents.sort((left, right) => left.name.localeCompare(right.name));
    await Promise.all(
      dirents.map(async (dirent) => {
        if (dirent.name.startsWith('.') || dirent.name === 'node_modules') return;
        const fullPath = join(dir, dirent.name);
        const relPath = relPrefix ? `${relPrefix}/${dirent.name}` : dirent.name;
        const info = await stat(fullPath, { bigint: true }).catch(() => null);
        if (!info) return;
        if (info.isDirectory()) {
          entries.push(`d:${relPath}`);
          trackedEntries.push({ path: fullPath, ino: info.ino, mtimeNs: info.mtimeNs, size: info.size, isDirectory: true });
          await walk(fullPath, relPath, depth + 1);
          return;
        }
        if (info.isFile()) {
          entries.push(`f:${relPath}:${info.ino}:${info.mtimeNs}:${info.size}`);
          trackedEntries.push({ path: fullPath, ino: info.ino, mtimeNs: info.mtimeNs, size: info.size, isDirectory: false });
        }
      }),
    );
  };

  await walk(rootDir, '', 0);
  entries.sort();
  return { digest: entries.join('\n'), trackedEntries };
}
