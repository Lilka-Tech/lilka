import { Injectable } from '@nestjs/common';
import type { ToolSet } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import type { AttachedSkillMetadata, SubagentDiscoveryContext } from '@/server/shared/types/message-generation.type';
import { isStreamInterceptedToolName } from '@/server/shared/types/message-generation.type';
import { BackgroundProcessRegistry } from '../../domain/services/background-process-registry.service';
import { ToolDiscoveryService } from '../../domain/services/tool-discovery.service';
import type { ToolDefinition } from '../../domain/types/tool.types';
import { DiscoveryTools, EXECUTE_MCP_SCHEMA, EXECUTE_TOOL_SCHEMA, FIND_MCP_SCHEMA, SEARCH_TOOLS_SCHEMA } from '../tools/runtime';

export type DiscoveryToolSetBuildOptions = {
  executionScope?: import('@/server/lilka/tools/domain/types/tool.types').ToolExecutionScope;
  abortSignal?: AbortSignal;
  permittedSkillRefs?: string[];
  attachedSkills?: AttachedSkillMetadata[];
  subagentDiscovery?: SubagentDiscoveryContext;
  toolExecutionMode?: ToolExecutionMode;
  transformToolArgs?: (name: string, args: Record<string, unknown>) => Record<string, unknown>;
  customTools?: Map<string, ToolDefinition>;
};

@Injectable()
export class DiscoveryToolSetBuilder {
  constructor(
    @InjectPinoLogger(DiscoveryToolSetBuilder.name)
    private readonly logger: PinoLogger,
    private readonly discoveryService: ToolDiscoveryService,
    private readonly backgroundProcessRegistry: BackgroundProcessRegistry,
  ) {}

  async build(permittedNamesInput: string[], permittedMcpNames: string[] = [], options: DiscoveryToolSetBuildOptions = {}): Promise<ToolSet> {
    let permittedNames = permittedNamesInput;
    const { jsonSchema, tool } = await loadAiRuntime();
    this.logger.debug(`input=permittedNames.length=${permittedNames.length}, permittedMcpNames.length=${permittedMcpNames.length}`);
    const tools: ToolSet = {};
    const { abortSignal, permittedSkillRefs = [], attachedSkills, subagentDiscovery } = options;
    // Declaration-only delegation tools require the native stream interceptor.
    // ACP owns its loop and cannot execute these tools through a workspace bridge.
    permittedNames = permittedNames.filter((name) => Boolean(subagentDiscovery) || !isStreamInterceptedToolName(name));
    const toolExecutionMode = options.toolExecutionMode ?? ToolExecutionMode.SYNC;
    const isAsync = toolExecutionMode === ToolExecutionMode.ASYNC;
    const discoveryContext = { executionScope: options.executionScope, attachedSkills, subagentDiscovery, customTools: options.customTools };

    if (permittedNames.length > 0) {
      tools.search_tools = tool({
        description: DiscoveryTools.search_tools.description,
        inputSchema: jsonSchema(SEARCH_TOOLS_SCHEMA),
        execute: async ({ query, include_schema }) => this.discoveryService.search(query, include_schema ?? false, permittedNames, discoveryContext),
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
        inputSchema: jsonSchema(executeToolSchema),
        execute: async (input) => {
          const rawArgs = this.extractToolArgs(input);
          const args = options.transformToolArgs ? options.transformToolArgs(input.name, rawArgs) : rawArgs;

          if (isAsync) {
            const explicitBlocking = (input as Record<string, unknown>).blocking;
            const shouldBlock = explicitBlocking !== undefined ? explicitBlocking === true : true;

            if (!shouldBlock) {
              const { processId } = this.backgroundProcessRegistry.register(input.name, (childAbortSignal) => {
                return this.discoveryService.execute(input.name, args, permittedNames, childAbortSignal, permittedSkillRefs, discoveryContext);
              });
              return { processId, status: 'running', tool: input.name };
            }
          }

          return this.discoveryService.execute(input.name, args, permittedNames, abortSignal, permittedSkillRefs, discoveryContext);
        },
      });
    }

    if (permittedMcpNames.length > 0) {
      tools.find_mcp = tool({
        description: DiscoveryTools.find_mcp.description,
        inputSchema: jsonSchema(FIND_MCP_SCHEMA),
        execute: async ({ query, include_schema }) => this.discoveryService.findMcp(query, include_schema ?? false, permittedMcpNames),
      });

      const executeMcpSchema = isAsync
        ? {
            ...EXECUTE_MCP_SCHEMA,
            properties: {
              ...(EXECUTE_MCP_SCHEMA.properties as object),
              blocking: { type: 'boolean', description: 'If false, run in background and return a processId. Default: true (wait for result).' },
            },
          }
        : EXECUTE_MCP_SCHEMA;

      tools.execute_mcp = tool({
        description: DiscoveryTools.execute_mcp.description,
        inputSchema: jsonSchema(executeMcpSchema),
        execute: async (input) => {
          const args = this.extractToolArgs(input);

          if (isAsync) {
            const explicitBlocking = (input as Record<string, unknown>).blocking;
            const shouldBlock = explicitBlocking !== undefined ? explicitBlocking === true : true;

            if (!shouldBlock) {
              const { processId } = this.backgroundProcessRegistry.register(`mcp:${input.name}`, (childAbortSignal) => {
                return this.discoveryService.executeMcp(input.name, args, permittedMcpNames, childAbortSignal);
              });
              return { processId, status: 'running', tool: input.name };
            }
          }

          return this.discoveryService.executeMcp(input.name, args, permittedMcpNames, abortSignal);
        },
      });
    }

    return tools;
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
