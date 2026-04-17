import { Injectable } from '@nestjs/common';
import { jsonSchema, tool } from 'ai';
import { PinoLogger } from 'nestjs-pino';
import { ToolDiscoveryContract } from '../../domain/contracts/tool-discovery.contract';
import { type DomainToolSet, ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import { ToolSetBuilderService } from '../../domain/services/tool-set-builder.service';
import type { ToolPermissionInput, ToolSetBuildOptions } from '../../domain/types/tool-set-builder.type';

const SEARCH_TOOLS_SCHEMA = {
  type: 'object' as const,
  properties: {
    query: {
      type: 'string' as const,
      description: 'Search term to find tools by name or description',
    },
    // biome-ignore lint/style/useNamingConvention: external LLM tool JSON schema property
    include_schema: {
      type: 'boolean' as const,
      description:
        'If true, includes the full parameters schema for each tool in the result. Use this when you need to know which arguments to pass to execute_tool.',
    },
  },
  required: ['query'] as const,
};

const EXECUTE_TOOL_SCHEMA = {
  type: 'object' as const,
  properties: {
    name: { type: 'string' as const, description: 'Exact name of the tool to execute' },
    args: {
      type: 'object' as const,
      description: 'Arguments to pass to the tool. Use search_tools with include_schema=true to discover the required arguments.',
      additionalProperties: true,
    },
  },
  required: ['name', 'args'] as const,
};

/**
 * Outbound adapter that builds an AI SDK `ToolSet` from domain tool
 * permissions. The domain `ToolSetBuilderService` handles pure filtering
 * logic; the SDK runtime factories (`tool()`, `jsonSchema()`) live here.
 */
@Injectable()
export class ToolSetBuilderAdapter extends ToolSetBuilderContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly discovery: ToolDiscoveryContract,
    private readonly domainService: ToolSetBuilderService,
  ) {
    super();
  }

  buildToolSet(permissions: ToolPermissionInput[], options?: ToolSetBuildOptions): DomainToolSet {
    this.logger.info(`input=permissions.length=${permissions.length}`);
    const permittedNames = this.domainService.extractPermittedNames(permissions, options);

    return {
      // biome-ignore lint/style/useNamingConvention: external LLM tool name exposed to the agent
      search_tools: tool({
        description:
          'Search for available tools by keyword. Returns matching tool names and descriptions. ' +
          'Use include_schema=true to also get the parameters schema needed for execute_tool.',
        inputSchema: jsonSchema(SEARCH_TOOLS_SCHEMA),
        execute: async ({ query, include_schema }) => this.discovery.search(query, include_schema ?? false, permittedNames),
      }),
      // biome-ignore lint/style/useNamingConvention: external LLM tool name exposed to the agent
      execute_tool: tool({
        description: 'Execute a tool by its exact name with the given arguments. ' + 'First use search_tools to discover available tools and their schemas.',
        inputSchema: jsonSchema(EXECUTE_TOOL_SCHEMA),
        execute: async ({ name, args }) => this.discovery.execute(name, args ?? {}, permittedNames),
      }),
    };
  }
}
