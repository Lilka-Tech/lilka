import { Injectable, Optional } from '@nestjs/common';
import type { ToolSet } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { isAsyncGeneratorFunction, isAsyncIterable } from '@/server/shared/helpers/async-iterable.helper';
import { toAiSdkMultimodalOutput } from '@/server/shared/helpers/multimodal-tool-output.helper';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { type AttachedSkillMetadata, isStreamInterceptedToolName, type SubagentDiscoveryContext } from '@/server/shared/types/message-generation.type';
import { CodeModeRunnerService } from '../../application/services/code-mode-runner.service';
import { BackgroundProcessRegistry } from '../../domain/services/background-process-registry.service';
import {
  type ToolDiscoveryExecuteContext,
  ToolDiscoveryService,
  type ToolListOptions,
  type ToolSearchFormat,
  type ToolSearchMode,
  type ToolSearchOptions,
} from '../../domain/services/tool-discovery.service';
import { pruneToolOutput } from '../../domain/services/tool-output-pruner';
import type { ToolDefinition, ToolExecutionScope } from '../../domain/types/tool.types';
import { DiscoveryTools, EXECUTE_TOOLS_SCHEMA, LIST_TOOLS_SCHEMA, SEARCH_TOOLS_SCHEMA } from '../tools/runtime';

export type DiscoveryToolSetBuildOptions = {
  executionScope?: ToolExecutionScope;
  abortSignal?: AbortSignal;
  permittedSkillRefs?: string[];
  attachedSkills?: AttachedSkillMetadata[];
  subagentDiscovery?: SubagentDiscoveryContext;
  toolExecutionMode?: ToolExecutionMode;
  transformToolArgs?: (name: string, args: Record<string, unknown>) => Record<string, unknown>;
  customTools?: Map<string, ToolDefinition>;
  /** Lazily resolves the latest project `.agents/tools/` definitions mid-turn. */
  resolveProjectTools?: () => Promise<Map<string, ToolDefinition>>;
  /** Optional allowlist filter applied to dynamically resolved project tools (e.g. curation tasks). */
  allowDynamicTool?: (name: string) => boolean;
  /** Optional lifecycle wrapper applied to every nested tool call inside `code_mode`. */
  wrapNestedToolExecute?: (
    name: string,
    args: Record<string, unknown>,
    execute: (effectiveArgs: Record<string, unknown>) => Promise<unknown>,
    abortSignal?: AbortSignal,
  ) => Promise<unknown>;
};

/**
 * Retired top-level direct tools superseded by `execute_tools({ code_mode: true, code })`.
 * Filtered defensively even when historical DB permission rows still exist.
 */
const RETIRED_DIRECT_TOOL_NAMES = new Set(['execute']);

/**
 * Tools that own turn control flow, wrap execution, or wait indefinitely on long-running work.
 * Calling them inside time-bounded Code Mode would nest runtimes, hide control envelopes, or
 * abort long Line executions prematurely, so Code Mode refuses them with an actionable hint.
 */
const CODE_MODE_BLOCKED_TOOL_NAMES = new Set([
  'execute',
  'execute_tools',
  'execute_tool',
  'create_task',
  'submit_result',
  'ask_parent',
  'wait_for_task',
  'await_process',
  'spawn_subagent',
  'spawn_subagent_team',
  'message_subagent',
  'inspect_subagent_delivery',
]);

const PROXY_EXECUTE_WRAPPER_NAMES = new Set(['execute_tools', 'execute_tool']);
const CODE_MODE_WRAPPER_TOOL_NAMES = new Set(['execute', 'execute_tools', 'execute_tool']);
const DISCOVERY_TOP_LEVEL_TOOL_NAMES = new Set(['list_tools', 'search_tools']);

type ToolCallOptions = { abortSignal?: AbortSignal; toolCallId?: string };
type ListToolsInput = {
  group?: string;
  query?: string;
  limit?: number;
  offset?: number;
  format?: ToolSearchFormat;
  // biome-ignore lint/style/useNamingConvention: Matches JSON schema property name exposed to models
  include_schema?: boolean;
};
type SearchToolsInput = {
  query?: string;
  // biome-ignore lint/style/useNamingConvention: Matches JSON schema property name exposed to models
  include_schema?: boolean;
  mode?: ToolSearchMode;
  group?: string;
  limit?: number;
  offset?: number;
  names?: string[];
  format?: ToolSearchFormat;
};
type ExecuteToolsInput = {
  // biome-ignore lint/style/useNamingConvention: Matches JSON schema property name exposed to models
  code_mode?: boolean;
  name?: string;
  arguments?: Record<string, unknown>;
  args?: Record<string, unknown>;
  parameters?: Record<string, unknown>;
  code?: string;
  timeoutMs?: number;
  blocking?: boolean;
  [key: string]: unknown;
};
type AiRuntime = Awaited<ReturnType<typeof loadAiRuntime>>;
type CatalogSnapshot = {
  proxiedNames: string[];
  executePermittedNames: string[];
  codeModeNames: string[];
  customTools: Map<string, ToolDefinition>;
};
type DirectExecuteFn = (input: unknown, abortSignal?: AbortSignal, scope?: ToolExecutionScope) => unknown;

interface InitialToolPartitions {
  basePermittedNames: string[];
  explicitDirectNames: Set<string>;
  baseProxiedNames: string[];
  baseCodeModeNames: string[];
}

interface CatalogBuildParams {
  staticCustomTools: Map<string, ToolDefinition>;
  baseProxiedNames: string[];
  baseCodeModeNames: string[];
  explicitDirectNames: Set<string>;
  allowDynamicTool: (name: string) => boolean;
  subagentDiscovery?: SubagentDiscoveryContext;
  discoveryContext: ToolDiscoveryExecuteContext;
}

interface DiscoveryBuildContext {
  options: DiscoveryToolSetBuildOptions;
  explicitDirectNames: Set<string>;
  permittedSkillRefs: string[];
  discoveryContext: ToolDiscoveryExecuteContext;
  executionScope: ToolExecutionScope;
  resolveDef: (name: string) => ToolDefinition | null | undefined;
  refreshDynamicTools: () => Promise<CatalogSnapshot>;
}

interface DynamicCatalogLists {
  proxiedNames: string[];
  proxiedSet: Set<string>;
  codeModeNames: string[];
  codeModeSet: Set<string>;
}

function appendUnique(list: string[], seen: Set<string>, name: string): void {
  if (seen.has(name)) return;
  list.push(name);
  seen.add(name);
}

function isAllowedInProxy(name: string, definition: ToolDefinition, subagentDiscovery?: SubagentDiscoveryContext): boolean {
  if (RETIRED_DIRECT_TOOL_NAMES.has(name)) return false;
  return Boolean(subagentDiscovery) || !isStreamInterceptedToolName(name) || Boolean(definition.execute);
}

function isAllowedInCodeMode(name: string): boolean {
  return !CODE_MODE_BLOCKED_TOOL_NAMES.has(name) && !isStreamInterceptedToolName(name);
}

function extractExplicitWrapperArgs(record: Record<string, unknown>): Record<string, unknown> | null {
  const candidate = record.args ?? record.arguments ?? record.parameters;
  return candidate && typeof candidate === 'object' && !Array.isArray(candidate) ? (candidate as Record<string, unknown>) : null;
}

function readStringField(record: Record<string, unknown> | null, key: string): string | undefined {
  const value = record?.[key];
  return typeof value === 'string' ? value : undefined;
}

function isWrapperRecord(record: Record<string, unknown>): boolean {
  return typeof record.name === 'string' && PROXY_EXECUTE_WRAPPER_NAMES.has(record.name.trim());
}

function isDirectCodeModePayload(record: Record<string, unknown>): boolean {
  if (record.code_mode === true) return true;
  const rawName = typeof record.name === 'string' ? record.name.trim() : '';
  const isWrapperOrEmpty = rawName.length === 0 || PROXY_EXECUTE_WRAPPER_NAMES.has(rawName);
  return isWrapperOrEmpty && typeof record.code === 'string' && record.code.trim().length > 0;
}

function buildResolvedCodeMode(record: Record<string, unknown>, inheritedTimeout?: number): { code: string; timeoutMs?: number } {
  const nested = extractExplicitWrapperArgs(record);
  const code = readStringField(record, 'code') ?? readStringField(nested, 'code') ?? '';
  const timeoutMs = parseFiniteNumber(nested?.timeoutMs) ?? parseFiniteNumber(record.timeoutMs) ?? inheritedTimeout;
  return { code, timeoutMs };
}

function resolveCodeModeStep(record: Record<string, unknown>, depth: number, inheritedTimeout?: number): { code: string; timeoutMs?: number } | null {
  const timeout = parseFiniteNumber(record.timeoutMs) ?? inheritedTimeout;
  if (isDirectCodeModePayload(record)) return buildResolvedCodeMode(record, timeout);
  if (depth >= 2 || !isWrapperRecord(record)) return null;
  const nested = extractExplicitWrapperArgs(record);
  return nested ? resolveCodeModeStep(nested, depth + 1, timeout) : null;
}

function resolveCodeModeInput(input: ExecuteToolsInput | undefined): { code: string; timeoutMs?: number } | null {
  if (!input || typeof input !== 'object') return null;
  return resolveCodeModeStep(input, 0);
}

function isCodeModeCall(input: ExecuteToolsInput | undefined): boolean {
  return resolveCodeModeInput(input) !== null;
}

export function isExecuteToolsCodeModeInput(input: unknown): boolean {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  return resolveCodeModeInput(input as ExecuteToolsInput) !== null;
}

function hasMultimodalMedia(output: unknown): boolean {
  if (!output || typeof output !== 'object' || Array.isArray(output)) return false;
  const media = (output as { __lilkaMedia?: unknown }).__lilkaMedia;
  return Array.isArray(media) && media.length > 0;
}

function addDynamicCatalogEntry(
  name: string,
  definition: ToolDefinition,
  subagentDiscovery: SubagentDiscoveryContext | undefined,
  lists: DynamicCatalogLists,
): void {
  if (isAllowedInProxy(name, definition, subagentDiscovery)) {
    appendUnique(lists.proxiedNames, lists.proxiedSet, name);
  }
  if (isAllowedInCodeMode(name)) {
    appendUnique(lists.codeModeNames, lists.codeModeSet, name);
  }
}

function computeDynamicCatalog(params: CatalogBuildParams, dynamicTools: Map<string, ToolDefinition>): CatalogSnapshot {
  const mergedCustomTools = new Map(params.staticCustomTools);
  const lists: DynamicCatalogLists = {
    proxiedNames: [...params.baseProxiedNames],
    proxiedSet: new Set(params.baseProxiedNames),
    codeModeNames: [...params.baseCodeModeNames],
    codeModeSet: new Set(params.baseCodeModeNames),
  };

  for (const [name, definition] of dynamicTools) {
    if (RETIRED_DIRECT_TOOL_NAMES.has(name) || !params.allowDynamicTool(name)) continue;
    mergedCustomTools.set(name, definition);
    // Pre-existing explicit direct tools declared at build time stay outside the proxy catalog.
    // Newly created `directExpose: true` tools added mid-turn are not in `explicitDirectNames`,
    // so they remain discoverable and executable via proxy and code mode immediately.
    if (params.explicitDirectNames.has(name)) continue;
    addDynamicCatalogEntry(name, definition, params.subagentDiscovery, lists);
  }

  params.discoveryContext.customTools = mergedCustomTools;
  return {
    proxiedNames: lists.proxiedNames,
    executePermittedNames: lists.proxiedNames,
    codeModeNames: lists.codeModeNames,
    customTools: mergedCustomTools,
  };
}

function formatBoundedToolOutput(targetDef: ToolDefinition | null | undefined, toolCallId: string, input: unknown, output: unknown) {
  if (targetDef?.toModelOutput) {
    return targetDef.toModelOutput({ toolCallId, input, output }) as never;
  }
  const boundedOutput = pruneToolOutput(output);
  if (typeof boundedOutput === 'string') return { type: 'text' as const, value: boundedOutput };
  return { type: 'json' as const, value: (boundedOutput ?? null) as never };
}

function buildDirectToModelOutput(
  name: string,
  fallback: NonNullable<ToolDefinition['toModelOutput']>,
  resolveDef: (toolName: string) => ToolDefinition | null | undefined,
) {
  return (modelOutputOptions: { toolCallId: string; input: unknown; output: unknown }) => {
    const liveDef = resolveDef(name);
    const handler = liveDef?.toModelOutput ?? fallback;
    return handler(modelOutputOptions) as never;
  };
}

function buildStreamingDirectExecute(
  name: string,
  execute: DirectExecuteFn,
  isDynamicDirect: boolean,
  ctx: DiscoveryBuildContext,
  scoped: (callOptions?: ToolCallOptions) => ToolExecutionScope,
) {
  return async function* (input: unknown, callOptions?: ToolCallOptions) {
    if (!isDynamicDirect) {
      yield* execute(input, callOptions?.abortSignal, scoped(callOptions)) as AsyncIterable<unknown>;
      return;
    }
    await ctx.refreshDynamicTools();
    const liveDef = ctx.resolveDef(name);
    if (!liveDef?.execute) {
      yield { success: false, isError: true, code: 'TOOL_NOT_FOUND', error: `Tool "${name}" not found` };
      return;
    }
    const liveResult = liveDef.execute(input, callOptions?.abortSignal, scoped(callOptions));
    if (isAsyncIterable(liveResult)) yield* liveResult;
    else yield await liveResult;
  };
}

function buildAsyncDirectExecute(
  name: string,
  execute: DirectExecuteFn,
  isDynamicDirect: boolean,
  ctx: DiscoveryBuildContext,
  scoped: (callOptions?: ToolCallOptions) => ToolExecutionScope,
) {
  return async (input: unknown, callOptions?: ToolCallOptions) => {
    if (!isDynamicDirect) {
      return execute(input, callOptions?.abortSignal, scoped(callOptions));
    }
    await ctx.refreshDynamicTools();
    const liveDef = ctx.resolveDef(name);
    if (!liveDef?.execute) return { success: false, isError: true, code: 'TOOL_NOT_FOUND', error: `Tool "${name}" not found` };
    return liveDef.execute(input, callOptions?.abortSignal, scoped(callOptions));
  };
}

function buildExecuteToolsSchema(isAsync: boolean) {
  if (!isAsync) return EXECUTE_TOOLS_SCHEMA;
  return {
    ...EXECUTE_TOOLS_SCHEMA,
    properties: {
      ...(EXECUTE_TOOLS_SCHEMA.properties as object),
      blocking: {
        type: 'boolean',
        description: 'Single-tool mode only: if false, run in background and return a processId. Default: true (wait for result).',
      },
    },
  };
}

export function formatCodeModeBlockedMessage(name: string): string {
  if (CODE_MODE_WRAPPER_TOOL_NAMES.has(name)) {
    return 'Do not call tools.execute_tools inside code_mode — call the target tool directly via await tools.<name>(args) (e.g. await tools.file_read({ path: "..." }) or await tools.run_shell({ command: "..." })).';
  }
  if (DISCOVERY_TOP_LEVEL_TOOL_NAMES.has(name)) {
    return `Call ${name}(...) as a top-level tool directly, not inside code_mode.`;
  }
  const hint = `Call it via execute_tools({ name: "${name}", args: ... }) without code_mode: true.`;
  return `Tool "${name}" is not available inside code mode (control-flow and long-running wait tools cannot run in time-bounded Code Mode). ${hint}`;
}

function validateProxyToolTarget(name: string, explicitDirectNames: ReadonlySet<string>): { code: string; error: string } | null {
  if (!name) {
    return {
      code: 'INVALID_TOOL_CALL',
      error: 'Invalid execute_tools call: provide `name` (and `args`) for a single tool call, or `code_mode: true` with `code` for multi-tool orchestration.',
    };
  }
  if (PROXY_EXECUTE_WRAPPER_NAMES.has(name)) {
    return {
      code: 'INVALID_TOOL_CALL',
      error: 'Invalid execute_tools call: pass the target tool name (e.g. name: "file_write") in `name`, not "execute_tools".',
    };
  }
  if (DISCOVERY_TOP_LEVEL_TOOL_NAMES.has(name)) {
    return {
      code: 'DIRECT_TOOL_CALL_REQUIRED',
      error: `Call ${name}(...) as a top-level tool directly, not inside execute_tools.`,
    };
  }
  if (explicitDirectNames.has(name)) {
    return {
      code: 'DIRECT_TOOL_CALL_REQUIRED',
      error: `Tool "${name}" is exposed directly; call it directly instead of via execute_tools.`,
    };
  }
  return null;
}

@Injectable()
export class DiscoveryToolSetBuilder {
  private fallbackCodeModeRunner?: CodeModeRunnerService;

  constructor(
    @InjectPinoLogger(DiscoveryToolSetBuilder.name)
    private readonly logger: PinoLogger,
    private readonly discoveryService: ToolDiscoveryService,
    private readonly backgroundProcessRegistry: BackgroundProcessRegistry,
    @Optional() private readonly codeModeRunner?: CodeModeRunnerService,
  ) {}

  async build(permittedNamesInput: string[], permittedMcpNames: string[] = [], options: DiscoveryToolSetBuildOptions = {}): Promise<ToolSet> {
    const runtime = await loadAiRuntime();
    this.logger.debug(`input=permittedNames.length=${permittedNamesInput.length}, permittedMcpNames.length=${permittedMcpNames.length}`);
    const tools: ToolSet = {};
    const staticCustomTools = new Map<string, ToolDefinition>(options.customTools ?? []);
    const allowDynamicTool = options.allowDynamicTool ?? (() => true);
    // MCP tools are regular tools in this catalog; they are routed by name at
    // execution time and never get a separate proxy family.
    const discoveryContext: ToolDiscoveryExecuteContext = {
      executionScope: options.executionScope,
      attachedSkills: options.attachedSkills,
      subagentDiscovery: options.subagentDiscovery,
      customTools: new Map(staticCustomTools),
      permittedMcpNames,
    };
    const resolveDef = (name: string) => discoveryContext.customTools?.get(name) ?? this.discoveryService.getDefinition(name);

    const initialDynamicTools = await this.loadInitialDynamicTools(options, allowDynamicTool, discoveryContext);
    const partitions = this.partitionInitialTools(permittedNamesInput, initialDynamicTools, allowDynamicTool, options.subagentDiscovery, resolveDef);

    const catalogParams: CatalogBuildParams = {
      staticCustomTools,
      baseProxiedNames: partitions.baseProxiedNames,
      baseCodeModeNames: partitions.baseCodeModeNames,
      explicitDirectNames: partitions.explicitDirectNames,
      allowDynamicTool,
      subagentDiscovery: options.subagentDiscovery,
      discoveryContext,
    };
    let currentCatalog = computeDynamicCatalog(catalogParams, initialDynamicTools);

    const refreshDynamicTools = async (): Promise<CatalogSnapshot> => {
      if (!options.resolveProjectTools) return currentCatalog;
      currentCatalog = computeDynamicCatalog(catalogParams, await options.resolveProjectTools());
      return currentCatalog;
    };

    const permittedSkillRefs = options.permittedSkillRefs ?? [];
    const executionScope = this.createCodeModeScope(options, discoveryContext, permittedSkillRefs, refreshDynamicTools);
    discoveryContext.executionScope = executionScope;

    const ctx: DiscoveryBuildContext = {
      options,
      explicitDirectNames: partitions.explicitDirectNames,
      permittedSkillRefs,
      discoveryContext,
      executionScope,
      resolveDef,
      refreshDynamicTools,
    };

    this.registerDirectTools(tools, partitions, initialDynamicTools, ctx, runtime);
    if (this.shouldExposeProxyTools(currentCatalog, permittedMcpNames, options)) {
      const isAsync = (options.toolExecutionMode ?? ToolExecutionMode.SYNC) === ToolExecutionMode.ASYNC;
      this.registerProxyTools(tools, isAsync, ctx, runtime);
    }

    return tools;
  }

  private getCodeModeRunner(): CodeModeRunnerService {
    if (this.codeModeRunner) return this.codeModeRunner;
    if (!this.fallbackCodeModeRunner) {
      // nestjs-doctor-ignore-next-line architecture/no-manual-instantiation
      this.fallbackCodeModeRunner = new CodeModeRunnerService();
    }
    return this.fallbackCodeModeRunner;
  }

  private async loadInitialDynamicTools(
    options: DiscoveryToolSetBuildOptions,
    allowDynamicTool: (name: string) => boolean,
    discoveryContext: ToolDiscoveryExecuteContext,
  ): Promise<Map<string, ToolDefinition>> {
    const initialDynamicTools = options.resolveProjectTools ? await options.resolveProjectTools() : new Map<string, ToolDefinition>();
    for (const [name, definition] of initialDynamicTools) {
      if (!RETIRED_DIRECT_TOOL_NAMES.has(name) && allowDynamicTool(name)) {
        discoveryContext.customTools?.set(name, definition);
      }
    }
    return initialDynamicTools;
  }

  private isPermittedNameExposeable(
    name: string,
    subagentDiscovery: SubagentDiscoveryContext | undefined,
    resolveDef: (toolName: string) => ToolDefinition | null | undefined,
  ): boolean {
    if (RETIRED_DIRECT_TOOL_NAMES.has(name)) return false;
    if (subagentDiscovery || !isStreamInterceptedToolName(name)) return true;
    return this.discoveryService.hasExecutableTool(name) || Boolean(resolveDef(name)?.execute);
  }

  private partitionInitialTools(
    permittedNamesInput: string[],
    initialDynamicTools: Map<string, ToolDefinition>,
    allowDynamicTool: (name: string) => boolean,
    subagentDiscovery: SubagentDiscoveryContext | undefined,
    resolveDef: (toolName: string) => ToolDefinition | null | undefined,
  ): InitialToolPartitions {
    // Declaration-only delegation tools require the native stream interceptor.
    // ACP owns its loop and cannot execute these tools through a workspace bridge.
    // A DotAgents bridge with a real executor no longer needs the interceptor.
    const basePermittedNames = permittedNamesInput.filter((name) => this.isPermittedNameExposeable(name, subagentDiscovery, resolveDef));
    const initialCandidateNames = new Set(basePermittedNames);
    for (const [name, definition] of initialDynamicTools) {
      if (!RETIRED_DIRECT_TOOL_NAMES.has(name) && allowDynamicTool(name) && isAllowedInProxy(name, definition, subagentDiscovery)) {
        initialCandidateNames.add(name);
      }
    }
    const explicitDirectNames = new Set(
      [...initialCandidateNames].filter((name) => !RETIRED_DIRECT_TOOL_NAMES.has(name) && resolveDef(name)?.directExpose === true),
    );
    const baseProxiedNames = basePermittedNames.filter((name) => !explicitDirectNames.has(name));
    const baseCodeModeNames = baseProxiedNames.filter((name) => isAllowedInCodeMode(name));
    return {
      basePermittedNames,
      explicitDirectNames,
      baseProxiedNames,
      baseCodeModeNames,
    };
  }

  private createCodeModeScope(
    options: DiscoveryToolSetBuildOptions,
    discoveryContext: ToolDiscoveryExecuteContext,
    permittedSkillRefs: string[],
    refreshDynamicTools: () => Promise<CatalogSnapshot>,
  ): ToolExecutionScope {
    return {
      ...options.executionScope,
      codeMode: {
        ...options.executionScope?.codeMode,
        listTools: async () => (await refreshDynamicTools()).codeModeNames,
        dispatch: async (name, args, signal) => {
          const { codeModeNames, customTools } = await refreshDynamicTools();
          return this.dispatchCodeMode(
            name,
            args,
            codeModeNames,
            signal,
            permittedSkillRefs,
            { ...discoveryContext, customTools },
            options.transformToolArgs,
            options.wrapNestedToolExecute,
          );
        },
      },
    };
  }

  private registerDirectTools(
    tools: ToolSet,
    partitions: InitialToolPartitions,
    initialDynamicTools: Map<string, ToolDefinition>,
    ctx: DiscoveryBuildContext,
    runtime: AiRuntime,
  ): void {
    const basePermittedSet = new Set(partitions.basePermittedNames);
    const hasResolver = Boolean(ctx.options.resolveProjectTools);
    for (const name of partitions.explicitDirectNames) {
      const definition = ctx.resolveDef(name);
      if (!definition?.execute) continue;
      const isDynamicDirect = hasResolver && initialDynamicTools.has(name) && !basePermittedSet.has(name);
      tools[name] = this.buildDirectToolEntry(name, definition, isDynamicDirect, ctx, runtime);
    }
  }

  private buildDirectToolEntry(
    name: string,
    definition: ToolDefinition,
    isDynamicDirect: boolean,
    ctx: DiscoveryBuildContext,
    runtime: AiRuntime,
  ): ToolSet[string] {
    const execute = definition.execute as DirectExecuteFn;
    const streaming = definition.streaming === true || isAsyncGeneratorFunction(execute);
    const scoped = (callOptions?: ToolCallOptions): ToolExecutionScope => ({
      ...ctx.executionScope,
      codeMode: { ...ctx.executionScope.codeMode, parentToolCallId: callOptions?.toolCallId },
    });
    const toModelOutput = definition.toModelOutput ? buildDirectToModelOutput(name, definition.toModelOutput, ctx.resolveDef) : undefined;
    const executeHandler = streaming
      ? buildStreamingDirectExecute(name, execute, isDynamicDirect, ctx, scoped)
      : buildAsyncDirectExecute(name, execute, isDynamicDirect, ctx, scoped);
    return runtime.tool({
      description: definition.description,
      inputSchema: runtime.jsonSchema(definition.parametersSchema),
      ...(toModelOutput ? { toModelOutput } : {}),
      execute: executeHandler as never,
    }) as unknown as ToolSet[string];
  }

  private shouldExposeProxyTools(currentCatalog: CatalogSnapshot, permittedMcpNames: string[], options: DiscoveryToolSetBuildOptions): boolean {
    return currentCatalog.proxiedNames.length > 0 || permittedMcpNames.length > 0 || Boolean(options.resolveProjectTools);
  }

  private registerProxyTools(tools: ToolSet, isAsync: boolean, ctx: DiscoveryBuildContext, runtime: AiRuntime): void {
    tools.list_tools = runtime.tool({
      description: DiscoveryTools.list_tools.description,
      inputSchema: runtime.jsonSchema<ListToolsInput>(LIST_TOOLS_SCHEMA),
      toModelOutput: ({ toolCallId, input, output }) => formatBoundedToolOutput(undefined, toolCallId, input, output),
      execute: async (input) => {
        const { proxiedNames, customTools } = await ctx.refreshDynamicTools();
        const listContext = { ...ctx.discoveryContext, customTools };
        return this.runList(proxiedNames, listContext, extractListOptions(input));
      },
    });

    tools.search_tools = runtime.tool({
      description: DiscoveryTools.search_tools.description,
      inputSchema: runtime.jsonSchema<SearchToolsInput>(SEARCH_TOOLS_SCHEMA),
      toModelOutput: ({ toolCallId, input, output }) => formatBoundedToolOutput(undefined, toolCallId, input, output),
      execute: async (input) => {
        const { proxiedNames, customTools } = await ctx.refreshDynamicTools();
        const searchContext = { ...ctx.discoveryContext, customTools };
        return this.runSearch(input.query ?? '', input.include_schema ?? false, proxiedNames, searchContext, extractSearchOptions(input));
      },
    });

    const proxyExecute = Object.assign(
      (input: ExecuteToolsInput, callOptions?: ToolCallOptions) => this.dispatchProxyExecute(input, isAsync, ctx, callOptions),
      {
        isStreamingCall: (input: unknown) => this.isStreamingProxyCall(input as ExecuteToolsInput, isAsync, ctx),
      },
    );

    tools.execute_tools = runtime.tool({
      description: DiscoveryTools.execute_tools.description,
      inputSchema: runtime.jsonSchema<ExecuteToolsInput>(buildExecuteToolsSchema(isAsync)),
      toModelOutput: ({ toolCallId, input, output }) => this.formatProxyToolOutput(toolCallId, input, output, ctx.resolveDef),
      execute: proxyExecute as never,
    });
  }

  private formatProxyToolOutput(
    toolCallId: string,
    input: ExecuteToolsInput,
    output: unknown,
    resolveDef: (toolName: string) => ToolDefinition | null | undefined,
  ) {
    if (isCodeModeCall(input)) {
      if (hasMultimodalMedia(output)) return toAiSdkMultimodalOutput(output) as never;
      return formatBoundedToolOutput(undefined, toolCallId, input, output);
    }
    const resolved = this.unwrapProxyExecuteInput(input);
    const targetDef = resolved.name ? resolveDef(resolved.name) : undefined;
    return formatBoundedToolOutput(targetDef, toolCallId, resolved.rawArgs, output);
  }

  private unwrapProxyExecuteInput(input: ExecuteToolsInput): { name: string; rawArgs: Record<string, unknown>; blocking?: boolean } {
    let current = recordOf(input);
    const blocking = typeof current.blocking === 'boolean' ? current.blocking : undefined;
    for (let depth = 0; depth < 2; depth += 1) {
      if (typeof current.name !== 'string' || !PROXY_EXECUTE_WRAPPER_NAMES.has(current.name)) break;
      const nested = this.extractToolArgs(current);
      if (typeof nested.name !== 'string' || !nested.name) break;
      current = nested;
    }
    return {
      name: typeof current.name === 'string' ? current.name : '',
      rawArgs: this.extractToolArgs(current),
      blocking,
    };
  }

  private isStreamingProxyCall(input: ExecuteToolsInput, isAsync: boolean, ctx: DiscoveryBuildContext): boolean {
    if (isCodeModeCall(input)) return true;
    const resolved = this.unwrapProxyExecuteInput(input);
    const runInBackground = isAsync && resolved.blocking === false;
    const targetDef = resolved.name ? ctx.resolveDef(resolved.name) : undefined;
    return !runInBackground && Boolean(targetDef && (targetDef.streaming === true || isAsyncGeneratorFunction(targetDef.execute)));
  }

  private dispatchProxyExecute(input: ExecuteToolsInput, isAsync: boolean, ctx: DiscoveryBuildContext, callOptions?: ToolCallOptions): unknown {
    const codeModeInput = resolveCodeModeInput(input);
    if (codeModeInput) {
      return this.executeCodeModeCall(codeModeInput, ctx, callOptions);
    }
    if (this.isStreamingProxyCall(input, isAsync, ctx)) {
      const execute = () => this.executeProxyTool(input, isAsync, ctx, callOptions);
      return (async function* () {
        const result = await execute();
        if (isAsyncIterable(result)) yield* result;
        else yield result;
      })();
    }
    return this.executeProxyTool(input, isAsync, ctx, callOptions).then((result) => (isAsyncIterable(result) ? collapseStreamingResult(result) : result));
  }

  private async *executeCodeModeCall(
    resolved: { code: string; timeoutMs?: number },
    ctx: DiscoveryBuildContext,
    callOptions?: ToolCallOptions,
  ): AsyncGenerator<unknown, void, unknown> {
    if (!resolved.code.trim()) {
      yield {
        success: false,
        isError: true,
        code: 'INVALID_TOOL_CALL',
        error: 'Invalid execute_tools code_mode call: provide a non-empty `code` snippet calling authorized tools via await tools.<name>(args).',
      };
      return;
    }
    const dispatch = ctx.executionScope.codeMode?.dispatch;
    if (!dispatch) {
      yield {
        success: false,
        isError: true,
        code: 'CODE_MODE_UNAVAILABLE',
        error: 'Code mode dispatcher is unavailable for this turn.',
      };
      return;
    }
    const { codeModeNames } = await ctx.refreshDynamicTools();
    yield* this.getCodeModeRunner().run({
      code: resolved.code,
      dispatch,
      availableTools: codeModeNames,
      parentToolCallId: callOptions?.toolCallId,
      abortSignal: callOptions?.abortSignal ?? ctx.options.abortSignal,
      timeoutMs: resolved.timeoutMs,
    });
  }

  private async executeProxyTool(input: ExecuteToolsInput, isAsync: boolean, ctx: DiscoveryBuildContext, callOptions?: ToolCallOptions): Promise<unknown> {
    const resolved = this.unwrapProxyExecuteInput(input);
    const targetError = validateProxyToolTarget(resolved.name, ctx.explicitDirectNames);
    if (targetError) return { success: false, isError: true, ...targetError };
    const { executePermittedNames, customTools } = await ctx.refreshDynamicTools();
    const callContext: ToolDiscoveryExecuteContext = { ...ctx.discoveryContext, customTools };
    const args = ctx.options.transformToolArgs ? ctx.options.transformToolArgs(resolved.name, resolved.rawArgs) : resolved.rawArgs;

    if (isAsync && resolved.blocking === false) {
      return this.startBackgroundProxyTool(resolved.name, args, executePermittedNames, callContext, ctx);
    }
    const abortSignal = callOptions?.abortSignal ?? ctx.options.abortSignal;
    return this.discoveryService.execute(resolved.name, args, executePermittedNames, abortSignal, ctx.permittedSkillRefs, callContext);
  }

  private startBackgroundProxyTool(
    toolName: string,
    args: Record<string, unknown>,
    proxiedNames: string[],
    callContext: ToolDiscoveryExecuteContext,
    ctx: DiscoveryBuildContext,
  ): { processId: string; status: 'running'; tool: string } {
    const { processId } = this.backgroundProcessRegistry.register(
      toolName,
      (childAbortSignal) => this.discoveryService.execute(toolName, args, proxiedNames, childAbortSignal, ctx.permittedSkillRefs, callContext),
      undefined,
      {
        projectId: ctx.options.executionScope?.projectId ?? null,
        conversationId: ctx.options.executionScope?.conversationId ?? null,
      },
    );
    return { processId, status: 'running', tool: toolName };
  }

  /**
   * Executes one tool call from inside code mode. It reuses the same discovery
   * catalog as the proxy, so permissions, validation, MCP routing, skills and
   * custom tools behave identically. Control-flow and long-running wait tools are refused.
   */
  private dispatchCodeMode(
    name: string,
    args: Record<string, unknown>,
    permittedNames: string[],
    abortSignal: AbortSignal | undefined,
    permittedSkillRefs: string[],
    context: ToolDiscoveryExecuteContext,
    transformToolArgs?: DiscoveryToolSetBuildOptions['transformToolArgs'],
    wrapNestedToolExecute?: DiscoveryToolSetBuildOptions['wrapNestedToolExecute'],
  ): Promise<unknown> {
    if (!name || !isAllowedInCodeMode(name)) {
      return Promise.reject(new Error(formatCodeModeBlockedMessage(name)));
    }
    const runNested = async (effectiveArgs: Record<string, unknown>): Promise<unknown> => {
      const finalArgs = transformToolArgs ? transformToolArgs(name, effectiveArgs) : effectiveArgs;
      if (name === 'list_tools') return this.runList(permittedNames, context, extractListOptions(finalArgs));
      if (name === 'search_tools') return this.dispatchCodeModeSearch(finalArgs, permittedNames, context);
      const result = await this.discoveryService.execute(name, finalArgs, permittedNames, abortSignal, permittedSkillRefs, context);
      return collapseStreamingResult(result);
    };
    if (wrapNestedToolExecute) {
      return wrapNestedToolExecute(name, args, runNested, abortSignal);
    }
    return runNested(args);
  }

  private dispatchCodeModeSearch(args: Record<string, unknown>, permittedNames: string[], context: ToolDiscoveryExecuteContext): Promise<unknown> {
    const query = typeof args.query === 'string' ? args.query : '';
    return this.runSearch(query, args.include_schema === true, permittedNames, context, extractSearchOptions(args));
  }

  private async runList(permittedNames: string[], context: ToolDiscoveryExecuteContext, listOptions?: ToolListOptions): Promise<unknown> {
    if (typeof this.discoveryService.listCatalog === 'function') {
      return listOptions
        ? await this.discoveryService.listCatalog(permittedNames, context, listOptions)
        : await this.discoveryService.listCatalog(permittedNames, context);
    }
    return { groups: [], totalGroups: 0, totalTools: 0, offset: listOptions?.offset ?? 0, hasMore: false, matchMode: 'groups' as const };
  }

  private formatSearchEnvelope(
    outcome: {
      tools: unknown[];
      total: number;
      offset?: number;
      hasMore: boolean;
      nextOffset?: number;
      groups?: Record<string, number>;
      matchMode: string;
      error?: string;
    },
    fallbackOffset: number,
  ) {
    return {
      tools: outcome.tools,
      total: outcome.total,
      offset: outcome.offset ?? fallbackOffset,
      hasMore: outcome.hasMore,
      ...(outcome.nextOffset !== undefined ? { nextOffset: outcome.nextOffset } : {}),
      ...(outcome.groups ? { groups: outcome.groups } : {}),
      matchMode: outcome.matchMode,
      ...(outcome.error ? { error: outcome.error } : {}),
    };
  }

  private async runSearch(
    query: string,
    includeSchema: boolean,
    permittedNames: string[],
    context: ToolDiscoveryExecuteContext,
    searchOptions?: ToolSearchOptions,
  ): Promise<unknown> {
    const fallbackOffset = searchOptions?.offset ?? 0;
    if (typeof this.discoveryService.searchWithMeta === 'function') {
      const outcome = searchOptions
        ? await this.discoveryService.searchWithMeta(query, includeSchema, permittedNames, context, searchOptions)
        : await this.discoveryService.searchWithMeta(query, includeSchema, permittedNames, context);
      return this.formatSearchEnvelope(outcome, fallbackOffset);
    }
    const list = searchOptions
      ? await this.discoveryService.search(query, includeSchema, permittedNames, context, searchOptions)
      : await this.discoveryService.search(query, includeSchema, permittedNames, context);
    return { tools: list, total: list.length, offset: fallbackOffset, hasMore: false, matchMode: 'specific' as const };
  }

  private extractToolArgs(input: {
    name?: unknown;
    args?: Record<string, unknown>;
    arguments?: Record<string, unknown>;
    parameters?: Record<string, unknown>;
    blocking?: unknown;
    // biome-ignore lint/style/useNamingConvention: Matches JSON schema property name exposed to models
    code_mode?: unknown;
    code?: unknown;
    timeoutMs?: unknown;
    [key: string]: unknown;
  }): Record<string, unknown> {
    const explicit = input.args ?? input.arguments ?? input.parameters;
    if (explicit && typeof explicit === 'object' && !Array.isArray(explicit)) return explicit as Record<string, unknown>;
    // Some models flatten the envelope, emitting the inner tool's arguments as
    // siblings of `name` (e.g. { name: "dir_list", path: "..." }) instead of
    // nesting them under `args`. Recover those sibling keys so the inner tool
    // still receives its arguments instead of an empty object.
    const {
      name: _name,
      args: _args,
      arguments: _arguments,
      parameters: _parameters,
      blocking: _blocking,
      code_mode: _codeMode,
      code: _code,
      timeoutMs: _timeoutMs,
      ...rest
    } = input;
    return rest as Record<string, unknown>;
  }
}

const VALID_SEARCH_MODES = new Set<ToolSearchMode>(['auto', 'text', 'regex']);
const VALID_SEARCH_FORMATS = new Set<ToolSearchFormat>(['summary', 'typescript', 'json_schema']);

function parseSearchMode(value: unknown): ToolSearchMode | undefined {
  return typeof value === 'string' && VALID_SEARCH_MODES.has(value as ToolSearchMode) ? (value as ToolSearchMode) : undefined;
}

function parseSearchFormat(value: unknown): ToolSearchFormat | undefined {
  return typeof value === 'string' && VALID_SEARCH_FORMATS.has(value as ToolSearchFormat) ? (value as ToolSearchFormat) : undefined;
}

function parseSearchGroup(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function parseFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function parseSearchLimit(value: unknown): number | undefined {
  return parseFiniteNumber(value);
}

function parseSearchOffset(value: unknown): number | undefined {
  const num = parseFiniteNumber(value);
  return num !== undefined && num >= 0 ? Math.trunc(num) : undefined;
}

function parseSearchNames(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const cleaned = value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim());
  return cleaned.length > 0 ? cleaned : undefined;
}

function compactDefinedOptions<T extends Record<string, unknown>>(entries: T): T | undefined {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entries)) {
    if (value !== undefined) result[key] = value;
  }
  return Object.keys(result).length > 0 ? (result as T) : undefined;
}

function extractListOptions(input: {
  group?: unknown;
  query?: unknown;
  limit?: unknown;
  offset?: unknown;
  format?: unknown;
  // biome-ignore lint/style/useNamingConvention: Matches JSON schema property name exposed to models
  include_schema?: unknown;
}): ToolListOptions | undefined {
  return compactDefinedOptions<ToolListOptions>({
    group: parseSearchGroup(input.group),
    query: parseSearchGroup(input.query),
    limit: parseSearchLimit(input.limit),
    offset: parseSearchOffset(input.offset),
    format: parseSearchFormat(input.format),
    includeSchema: input.include_schema === true ? true : undefined,
  });
}

function extractSearchOptions(input: {
  mode?: unknown;
  group?: unknown;
  limit?: unknown;
  offset?: unknown;
  names?: unknown;
  format?: unknown;
}): ToolSearchOptions | undefined {
  const options: ToolSearchOptions = {};
  const mode = parseSearchMode(input.mode);
  const group = parseSearchGroup(input.group);
  const limit = parseSearchLimit(input.limit);
  const offset = parseSearchOffset(input.offset);
  const names = parseSearchNames(input.names);
  const format = parseSearchFormat(input.format);
  if (mode) options.mode = mode;
  if (group) options.group = group;
  if (limit !== undefined) options.limit = limit;
  if (offset !== undefined) options.offset = offset;
  if (names) options.names = names;
  if (format) options.format = format;
  return Object.keys(options).length > 0 ? options : undefined;
}

async function collapseStreamingResult(result: unknown): Promise<unknown> {
  // A streaming tool (a bridge yielding events) cannot stream through the
  // code runtime's promise boundary; keep its terminal value only.
  if (!isAsyncIterable(result)) return result;
  const iterator = result[Symbol.asyncIterator]();
  let last: unknown;
  for (;;) {
    const step = await iterator.next();
    if (step.done) return last;
    last = step.value;
  }
}

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
