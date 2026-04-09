import { Injectable } from '@nestjs/common';
import { jsonSchema, tool, type ToolSet } from 'ai';
import { ToolDiscoveryService } from '@/server/modules/lilka/tools/domain/services/tool-discovery.service';

export interface ToolPermissionInput {
  tool?: { name: string } | null;
  needsApproval: boolean;
}

export interface ToolSetBuildOptions {
  currentDepth?: number;
  maxDepth?: number;
  subagentToolNames?: string[];
}

const SEARCH_TOOLS_SCHEMA = {
  type: 'object' as const,
  properties: {
    query: { type: 'string' as const, description: 'Search term to find tools by name or description' },
    include_schema: {
      type: 'boolean' as const,
      description: 'If true, includes the full parameters schema for each tool in the result. Use this when you need to know which arguments to pass to execute_tool.',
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

@Injectable()
export class ToolSetBuilderService {
  constructor(private readonly discovery: ToolDiscoveryService) {}

  buildToolSet(
    permissions: ToolPermissionInput[],
    options?: ToolSetBuildOptions,
  ): ToolSet {
    const permittedNames = this.extractPermittedNames(permissions, options);

    return {
      search_tools: tool({
        description:
          'Search for available tools by keyword. Returns matching tool names and descriptions. ' +
          'Use include_schema=true to also get the parameters schema needed for execute_tool.',
        inputSchema: jsonSchema(SEARCH_TOOLS_SCHEMA),
        execute: async ({ query, include_schema }) =>
          this.discovery.search(query, include_schema ?? false, permittedNames),
      }),
      execute_tool: tool({
        description:
          'Execute a tool by its exact name with the given arguments. ' +
          'First use search_tools to discover available tools and their schemas.',
        inputSchema: jsonSchema(EXECUTE_TOOL_SCHEMA),
        execute: async ({ name, args }) =>
          this.discovery.execute(name, args ?? {}, permittedNames),
      }),
    };
  }

  extractApprovalRequired(permissions: ToolPermissionInput[]): Set<string> {
    const approvalSet = new Set<string>();
    for (const permission of permissions) {
      const toolName = permission.tool?.name;
      if (toolName && permission.needsApproval) {
        approvalSet.add(toolName);
      }
    }
    return approvalSet;
  }

  private extractPermittedNames(
    permissions: ToolPermissionInput[],
    options?: ToolSetBuildOptions,
  ): string[] {
    const names: string[] = [];
    for (const perm of permissions) {
      const name = perm.tool?.name;
      if (!name) continue;
      if (this.shouldSkipSubagentTool(name, options)) continue;
      names.push(name);
    }
    return names;
  }

  private shouldSkipSubagentTool(
    toolName: string,
    options?: ToolSetBuildOptions,
  ): boolean {
    if (!options?.subagentToolNames?.includes(toolName)) return false;
    const depth = options.currentDepth ?? 0;
    const maxDepth = options.maxDepth ?? 3;
    if (depth + 1 >= maxDepth) return true;
    if (toolName === 'spawn_subagent_team' && depth > 0) return true;
    return false;
  }
}
