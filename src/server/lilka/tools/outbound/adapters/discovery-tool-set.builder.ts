import { Injectable } from '@nestjs/common';
import { jsonSchema, type ToolSet, tool } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AttachedSkillMetadata, SubagentDiscoveryContext } from '@/server/shared/types/message-generation.type';
import { BackgroundProcessRegistry } from '../../domain/services/background-process-registry.service';
import { ToolDiscoveryService } from '../../domain/services/tool-discovery.service';
import { DiscoveryTools, EXECUTE_MCP_SCHEMA, EXECUTE_TOOL_SCHEMA, FIND_MCP_SCHEMA, SEARCH_TOOLS_SCHEMA } from '../tools/runtime';

export type DiscoveryToolSetBuildOptions = {
  abortSignal?: AbortSignal;
  permittedSkillRefs?: string[];
  attachedSkills?: AttachedSkillMetadata[];
  subagentDiscovery?: SubagentDiscoveryContext;
};

@Injectable()
export class DiscoveryToolSetBuilder {
  constructor(
    @InjectPinoLogger(DiscoveryToolSetBuilder.name)
    private readonly logger: PinoLogger,
    private readonly discoveryService: ToolDiscoveryService,
    private readonly backgroundProcessRegistry: BackgroundProcessRegistry,
  ) {}

  build(permittedNames: string[], permittedMcpNames: string[] = [], options: DiscoveryToolSetBuildOptions = {}): ToolSet {
    this.logger.info(`input=permittedNames.length=${permittedNames.length}, permittedMcpNames.length=${permittedMcpNames.length}`);
    const tools: ToolSet = {};
    const { abortSignal, permittedSkillRefs = [], attachedSkills, subagentDiscovery } = options;
    const discoveryContext = { attachedSkills, subagentDiscovery };

    if (permittedNames.length > 0) {
      tools.search_tools = tool({
        description: DiscoveryTools.search_tools.description,
        inputSchema: jsonSchema(SEARCH_TOOLS_SCHEMA),
        execute: async ({ query, include_schema }) => this.discoveryService.search(query, include_schema ?? false, permittedNames),
      });
      tools.execute_tool = tool({
        description: DiscoveryTools.execute_tool.description,
        inputSchema: jsonSchema({
          ...EXECUTE_TOOL_SCHEMA,
          properties: {
            ...(EXECUTE_TOOL_SCHEMA.properties as object),
            blocking: { type: 'boolean', description: 'If false, run in background and return a processId. Default: true (wait for result).' },
          },
        }),
        execute: async (input) => {
          const args = this.extractToolArgs(input);
          const explicitBlocking = (input as Record<string, unknown>).blocking;
          const shouldBlock = explicitBlocking !== undefined ? explicitBlocking === true : true;

          if (shouldBlock) {
            return this.discoveryService.execute(input.name, args, permittedNames, abortSignal, permittedSkillRefs, discoveryContext);
          }

          const { processId } = this.backgroundProcessRegistry.register(
            input.name,
            (childAbortSignal) => {
              const merged = abortSignal ? AbortSignal.any([abortSignal, childAbortSignal]) : childAbortSignal;
              return this.discoveryService.execute(input.name, args, permittedNames, merged, permittedSkillRefs, discoveryContext);
            },
            abortSignal,
          );
          return { processId, status: 'running', tool: input.name };
        },
      });
    }

    if (permittedMcpNames.length > 0) {
      tools.find_mcp = tool({
        description: DiscoveryTools.find_mcp.description,
        inputSchema: jsonSchema(FIND_MCP_SCHEMA),
        execute: async ({ query, include_schema }) => this.discoveryService.findMcp(query, include_schema ?? false, permittedMcpNames),
      });
      tools.execute_mcp = tool({
        description: DiscoveryTools.execute_mcp.description,
        inputSchema: jsonSchema({
          ...EXECUTE_MCP_SCHEMA,
          properties: {
            ...(EXECUTE_MCP_SCHEMA.properties as object),
            blocking: { type: 'boolean', description: 'If false, run in background and return a processId. Default: true (wait for result).' },
          },
        }),
        execute: async (input) => {
          const args = this.extractToolArgs(input);
          const explicitBlocking = (input as Record<string, unknown>).blocking;
          const shouldBlock = explicitBlocking !== undefined ? explicitBlocking === true : true;

          if (shouldBlock) {
            return this.discoveryService.executeMcp(input.name, args, permittedMcpNames, abortSignal);
          }

          const { processId } = this.backgroundProcessRegistry.register(
            `mcp:${input.name}`,
            (childAbortSignal) => {
              const merged = abortSignal ? AbortSignal.any([abortSignal, childAbortSignal]) : childAbortSignal;
              return this.discoveryService.executeMcp(input.name, args, permittedMcpNames, merged);
            },
            abortSignal,
          );
          return { processId, status: 'running', tool: input.name };
        },
      });
    }

    return tools;
  }

  private extractToolArgs(input: {
    args?: Record<string, unknown>;
    arguments?: Record<string, unknown>;
    parameters?: Record<string, unknown>;
  }): Record<string, unknown> {
    return input.args ?? input.arguments ?? input.parameters ?? {};
  }
}
