import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DotAgentsRuntimeContextFactory } from '@/server/lilka/models/application/services/dotagents-runtime-context.factory';
import { RemoteGitBranchService } from '@/server/lilka/projects/remote-branches/domain/services/remote-git-branch.service';
import {
  DotAgentsSdkSyncService,
  importDotAgentsModule,
  PRIVILEGED_PROJECT_TOOL_CAPABILITIES,
  registerDotAgentsModuleResolver,
} from '@/server/shared/dotagents';
import { isAsyncGeneratorFunction } from '@/server/shared/helpers/async-iterable.helper';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { type AnyDefinedTool, type DotAgentsContext, type DotAgentsModelsConfig, isDefinedTool, isDefinedToolPack } from '@/shared/dotagents-sdk';
import { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import type { ToolDefinition, ToolExecutionScope } from '../../domain/types/tool.types';
import { DotAgentsCapabilityService } from './dotagents-capability.service';
import { DotAgentsScriptRunnerService } from './dotagents-script-runner.service';
import { DotAgentsToolFilesService, type ScopedDotAgentsTool, type ScopedDotAgentsToolPack } from './dotagents-tool-files.service';
import { TranscriptionService, type WhisperModel } from './transcription.service';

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
    for (const item of catalog.tools) {
      const definition = await this.toToolDefinition(item, packModelsBySlug.get(item.packSlug));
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
   * Project-scoped agents resolve their tools from this set.
   */
  async loadProjectToolDefinitions(projectId: string): Promise<Map<string, ToolDefinition>> {
    registerDotAgentsModuleResolver();
    const map = new Map<string, ToolDefinition>();
    const project = await this.files.listProjectTools(projectId).catch((error: unknown) => {
      this.logger.warn(`Could not read project DotAgents tools (${projectId}): ${error instanceof Error ? error.message : String(error)}`);
      return { tools: [], packs: [] };
    });

    const packModelsBySlug = indexPackModels(project.packs);
    for (const item of project.tools) {
      const definition = await this.toToolDefinition(item, packModelsBySlug.get(item.packSlug));
      if (definition) map.set(definition.name, definition);
    }
    return map;
  }

  private async toToolDefinition(item: ScopedDotAgentsTool, packModels?: DotAgentsModelsConfig | null): Promise<ToolDefinition | null> {
    if (item.definition?.trusted === false) {
      this.logger.warn(`Skipping untrusted project DotAgents tool ${item.relativePath} until project harness is trusted`);
      return null;
    }
    const mod = await importDotAgentsModule<{ default?: unknown }>(item.absolutePath).catch((error: unknown) => {
      this.logger.warn(`Failed to import DotAgents tool ${item.relativePath}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    });
    if (!mod) return null;

    let tool: AnyDefinedTool | null = null;
    if (isDefinedTool(mod.default)) {
      tool = mod.default;
    } else if (isDefinedToolPack(mod.default)) {
      tool = mod.default.tools.find((candidate) => candidate.name === item.slug) ?? null;
    }
    if (!tool) return null;

    const group = tool.pack ?? item.packSlug ?? 'custom_tools';
    const base: Omit<ToolDefinition, 'execute'> = {
      name: tool.name,
      description: tool.description,
      group,
      parametersSchema: tool.parametersJsonSchema as ToolDefinition['parametersSchema'],
      readOnly: tool.readOnly,
      dotAgentsManaged: true,
      ...(tool.directExpose ? { directExpose: true } : {}),
      ...(tool.toModelOutput ? { toModelOutput: tool.toModelOutput as NonNullable<ToolDefinition['toModelOutput']> } : {}),
    };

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
    const streaming = isAsyncGeneratorFunction(tool.execute);
    const execute = (args: unknown, optionsOrSignal?: unknown, scope?: ToolExecutionScope) => {
      const { abortSignal, toolCallId } = normalizeCallOptions(optionsOrSignal);
      const parsedArgs = tool.input.parse(args ?? {});
      const ctxPromise = this.buildContext(item, capabilities, scope, mergedModels, abortSignal, toolCallId);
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
    return {
      ...base,
      execute: async (args, optionsOrSignal, scope) => {
        const { abortSignal, toolCallId } = normalizeCallOptions(optionsOrSignal);
        const parsedArgs = tool.input.parse(args ?? {});
        const dotAgentsContext = await this.buildContext(item, [], scope, mergedModels, abortSignal, toolCallId);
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
  ): Promise<DotAgentsContext<Record<string, unknown>>> {
    const projectRoot = await this.resolveExecutionRoot(scope);
    const host = capabilities.length > 0 ? this.capabilities.build(capabilities, scope) : {};
    const actor = scope?.actor ?? {
      kind: scope?.subagent?.hasParentConversation || (scope?.subagent?.currentDepth ?? 0) > 0 ? ('subagent' as const) : ('agent' as const),
      id: scope?.agentId ?? 'anonymous',
      name: scope?.agentName ?? 'agent',
      depth: scope?.subagent?.currentDepth ?? 0,
      ...(scope?.subagent?.role ? { role: scope.subagent.role } : {}),
    };

    if (!this.contextFactory) {
      const unavailableModel = {
        id: 'unavailable',
        provider: 'unavailable',
        generateText: async () => {
          throw new Error('DOTAGENTS_MODEL_UNAVAILABLE');
        },
        generateObject: async () => {
          throw new Error('DOTAGENTS_MODEL_UNAVAILABLE');
        },
      };
      return {
        actor,
        workspace: {
          projectId: scope?.projectId ?? item.projectId ?? null,
          projectRoot,
          agentsRoot: item.scopeRoot,
          globalAgentsRoot: resolveDotAgentsUserRoot(),
          cwd: projectRoot,
        },
        session: {
          conversationId: scope?.conversationId ?? null,
          taskId: scope?.taskId ?? null,
          runId: scope?.runId ?? scope?.subagent?.generationRunId ?? null,
          principal: scope?.memoryPrincipal ?? null,
          toolCallId,
        },
        model: unavailableModel,
        host: host as Record<string, unknown>,
        signal: abortSignal,
        log: {
          debug: () => {},
          info: () => {},
          warn: () => {},
          error: () => {},
        },
      };
    }

    return this.contextFactory.build({
      projectId: scope?.projectId ?? item.projectId ?? null,
      agentId: scope?.agentId ?? null,
      agentName: scope?.agentName ?? null,
      conversationId: scope?.conversationId ?? null,
      taskId: scope?.taskId ?? null,
      runId: scope?.runId ?? scope?.subagent?.generationRunId ?? null,
      principal: scope?.memoryPrincipal ?? null,
      toolCallId,
      projectRoot,
      agentsRoot: item.scopeRoot,
      cwd: projectRoot,
      signal: abortSignal,
      activeModel: scope?.activeModel ?? null,
      supportModel: scope?.supportModel ?? null,
      models: mergedModels,
      ...(() => {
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
      })(),
      actor,
      host,
    });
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
