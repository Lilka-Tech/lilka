import { Injectable } from '@nestjs/common';
import type { ToolSet } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { isAsyncGeneratorFunction, isAsyncIterable } from '@/server/shared/helpers/async-iterable.helper';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { type AttachedSkillMetadata, isStreamInterceptedToolName, type SubagentDiscoveryContext } from '@/server/shared/types/message-generation.type';
import { BackgroundProcessRegistry } from '../../domain/services/background-process-registry.service';
import { ToolDiscoveryService } from '../../domain/services/tool-discovery.service';
import type { ToolDefinition, ToolExecutionScope } from '../../domain/types/tool.types';
import { DiscoveryTools, EXECUTE_TOOL_SCHEMA, SEARCH_TOOLS_SCHEMA } from '../tools/runtime';

export type DiscoveryToolSetBuildOptions = {
  executionScope?: ToolExecutionScope;
  abortSignal?: AbortSignal;
  permittedSkillRefs?: string[];
  attachedSkills?: AttachedSkillMetadata[];
  subagentDiscovery?: SubagentDiscoveryContext;
  toolExecutionMode?: ToolExecutionMode;
  transformToolArgs?: (name: string, args: Record<string, unknown>) => Record<string, unknown>;
  customTools?: Map<string, ToolDefinition>;
};

/**
 * Tools that own turn control flow. They react to parts the generation loop
 * inspects at the top level, so calling them inside code would hide their
 * control envelope; code mode refuses them instead.
 */
const CODE_MODE_BLOCKED_TOOL_NAMES = new Set([
  'execute',
  'send_task',
  'submit_result',
  'ask_parent',
  'spawn_subagent',
  'spawn_subagent_team',
  'message_subagent',
  'inspect_subagent_delivery',
]);

type ToolCallOptions = { abortSignal?: AbortSignal; toolCallId?: string };
type ExecuteToolInput = { name: string; arguments?: Record<string, unknown>; args?: Record<string, unknown>; blocking?: boolean };

@Injectable()
export class DiscoveryToolSetBuilder {
  constructor(
    @InjectPinoLogger(DiscoveryToolSetBuilder.name)
    private readonly logger: PinoLogger,
    private readonly discoveryService: ToolDiscoveryService,
    private readonly backgroundProcessRegistry: BackgroundProcessRegistry,
  ) {}

  async build(permittedNamesInput: string[], permittedMcpNames: string[] = [], options: DiscoveryToolSetBuildOptions = {}): Promise<ToolSet> {
    const { jsonSchema, tool } = await loadAiRuntime();
    this.logger.debug(`input=permittedNames.length=${permittedNamesInput.length}, permittedMcpNames.length=${permittedMcpNames.length}`);
    const tools: ToolSet = {};
    const { abortSignal, permittedSkillRefs = [], attachedSkills, subagentDiscovery } = options;
    // Declaration-only delegation tools require the native stream interceptor.
    // ACP owns its loop and cannot execute these tools through a workspace bridge.
    // A DotAgents bridge with a real executor no longer needs the interceptor.
    const permittedNames = permittedNamesInput.filter(
      (name) => Boolean(subagentDiscovery) || !isStreamInterceptedToolName(name) || this.discoveryService.hasExecutableTool(name),
    );
    const resolveDef = (name: string) => options.customTools?.get(name) ?? this.discoveryService.getDefinition(name);
    const directNames = new Set(permittedNames.filter((name) => resolveDef(name)?.directExpose === true));
    // Direct tools are called by name outside the proxy. Keeping them out of the
    // proxy catalog prevents a second, non-streaming execution path.
    const proxiedNames = permittedNames.filter((name) => !directNames.has(name));
    const codeModeNames = proxiedNames.filter((name) => !CODE_MODE_BLOCKED_TOOL_NAMES.has(name) && !isStreamInterceptedToolName(name));
    const toolExecutionMode = options.toolExecutionMode ?? ToolExecutionMode.SYNC;
    const isAsync = toolExecutionMode === ToolExecutionMode.ASYNC;
    // MCP tools are regular tools in this catalog; they are routed by name at
    // execution time and never get a separate proxy family.
    const discoveryContext = {
      executionScope: options.executionScope,
      attachedSkills,
      subagentDiscovery,
      customTools: options.customTools,
      permittedMcpNames,
    };
    const executionScope: ToolExecutionScope = {
      ...options.executionScope,
      codeMode: {
        ...options.executionScope?.codeMode,
        dispatch: (name, args, signal) =>
          this.dispatchCodeMode(
            name,
            options.transformToolArgs ? options.transformToolArgs(name, args) : args,
            codeModeNames,
            signal,
            permittedSkillRefs,
            discoveryContext,
          ),
      },
    };
    discoveryContext.executionScope = executionScope;

    for (const name of directNames) {
      const definition = resolveDef(name);
      if (!definition?.execute) continue;
      const execute = definition.execute as (input: unknown, abortSignal?: AbortSignal, scope?: ToolExecutionScope) => unknown;
      const streaming = definition.streaming === true || isAsyncGeneratorFunction(definition.execute);
      const scoped = (callOptions?: ToolCallOptions): ToolExecutionScope => ({
        ...executionScope,
        codeMode: { ...executionScope.codeMode, parentToolCallId: callOptions?.toolCallId },
      });
      tools[name] = tool({
        description: definition.description,
        inputSchema: jsonSchema(definition.parametersSchema),
        ...(definition.toModelOutput ? { toModelOutput: definition.toModelOutput as never } : {}),
        ...(streaming
          ? {
              execute: async function* (input: unknown, callOptions?: ToolCallOptions) {
                yield* execute(input, callOptions?.abortSignal, scoped(callOptions)) as AsyncIterable<unknown>;
              },
            }
          : { execute: (input: unknown, callOptions?: ToolCallOptions) => execute(input, callOptions?.abortSignal, scoped(callOptions)) }),
      }) as unknown as ToolSet[string];
    }

    if (proxiedNames.length > 0 || permittedMcpNames.length > 0) {
      tools.search_tools = tool({
        description: DiscoveryTools.search_tools.description,
        inputSchema: jsonSchema(SEARCH_TOOLS_SCHEMA),
        execute: async ({ query, include_schema }) => this.discoveryService.search(query, include_schema ?? false, proxiedNames, discoveryContext),
      });

      const executeToolSchema = isAsync
        ? {
            ...EXECUTE_TOOL_SCHEMA,
            properties: {
              ...(EXECUTE_TOOL_SCHEMA.properties as object),
              blocking: { type: 'boolean', description: 'If false, run in background and return a processId. Default: true (wait for result).' },
            },
          }
        : EXECUTE_TOOL_SCHEMA;

      tools.execute_tool = tool({
        description: DiscoveryTools.execute_tool.description,
        inputSchema: jsonSchema<ExecuteToolInput>(executeToolSchema),
        toModelOutput: ({ toolCallId, input, output }) => {
          const targetName = typeof input?.name === 'string' ? input.name : '';
          const targetDef = targetName ? resolveDef(targetName) : undefined;
          if (targetDef?.toModelOutput) {
            return targetDef.toModelOutput({ toolCallId, input: this.extractToolArgs(input), output }) as never;
          }
          if (typeof output === 'string') return { type: 'text', value: output };
          return { type: 'json', value: (output ?? null) as never };
        },
        execute: async (input) => {
          const rawArgs = this.extractToolArgs(input);
          const args = options.transformToolArgs ? options.transformToolArgs(input.name, rawArgs) : rawArgs;

          if (isAsync) {
            const explicitBlocking = (input as Record<string, unknown>).blocking;
            const shouldBlock = explicitBlocking !== undefined ? explicitBlocking === true : true;

            if (!shouldBlock) {
              const { processId } = this.backgroundProcessRegistry.register(
                input.name,
                (childAbortSignal) => {
                  return this.discoveryService.execute(input.name, args, proxiedNames, childAbortSignal, permittedSkillRefs, discoveryContext);
                },
                undefined,
                {
                  projectId: options.executionScope?.projectId ?? null,
                  conversationId: options.executionScope?.conversationId ?? null,
                },
              );
              return { processId, status: 'running', tool: input.name };
            }
          }

          return this.discoveryService.execute(input.name, args, proxiedNames, abortSignal, permittedSkillRefs, discoveryContext);
        },
      });
    }

    return tools;
  }

  /**
   * Executes one tool call from inside code mode. It reuses the same discovery
   * catalog as the proxy, so permissions, validation, MCP routing, skills and
   * custom tools behave identically. Control-flow tools are refused.
   */
  private async dispatchCodeMode(
    name: string,
    args: Record<string, unknown>,
    permittedNames: string[],
    abortSignal: AbortSignal | undefined,
    permittedSkillRefs: string[],
    context: import('../../domain/services/tool-discovery.service').ToolDiscoveryExecuteContext,
  ): Promise<unknown> {
    if (!name || CODE_MODE_BLOCKED_TOOL_NAMES.has(name) || isStreamInterceptedToolName(name))
      throw new Error(`Tool "${name}" is not available inside execute.`);
    if (name === 'search_tools') return this.discoveryService.search(String(args.query ?? ''), args.include_schema === true, permittedNames, context);
    if (name === 'execute_tool') {
      const inner = typeof args.name === 'string' ? args.name : '';
      const innerArgs = recordOf(args.args ?? args.arguments ?? args.parameters);
      return this.dispatchCodeMode(inner, innerArgs, permittedNames, abortSignal, permittedSkillRefs, context);
    }
    const result = await this.discoveryService.execute(name, args, permittedNames, abortSignal, permittedSkillRefs, context);
    // A streaming tool (a bridge yielding events) cannot stream through the
    // code runtime's promise boundary; keep its terminal value only.
    if (isAsyncIterable(result)) {
      let last: unknown;
      for await (const item of result) last = item;
      return last;
    }
    return result;
  }

  private extractToolArgs(input: {
    name?: unknown;
    args?: Record<string, unknown>;
    arguments?: Record<string, unknown>;
    parameters?: Record<string, unknown>;
    blocking?: unknown;
    [key: string]: unknown;
  }): Record<string, unknown> {
    const explicit = input.args ?? input.arguments ?? input.parameters;
    if (explicit && typeof explicit === 'object' && !Array.isArray(explicit)) return explicit as Record<string, unknown>;
    // Some models flatten the envelope, emitting the inner tool's arguments as
    // siblings of `name` (e.g. { name: "dir_list", path: "..." }) instead of
    // nesting them under `args`. Recover those sibling keys so the inner tool
    // still receives its arguments instead of an empty object.
    const { name: _name, args: _args, arguments: _arguments, parameters: _parameters, blocking: _blocking, ...rest } = input;
    return rest as Record<string, unknown>;
  }
}

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
