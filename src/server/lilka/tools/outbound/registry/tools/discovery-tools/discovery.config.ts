import type { ToolDefinition, ToolParametersSchema } from '@server/lilka/tools/domain/types/tool.types';

export const SEARCH_TOOLS_SCHEMA: ToolParametersSchema = {
  type: 'object',
  properties: {
    query: {
      type: 'string',
      description: 'Search term to find tools by name or description',
    },
    include_schema: {
      type: 'boolean',
      description:
        'If true, includes the full parameters schema for each tool in the result. Use this when you need to know which arguments to pass to execute_tool.',
    },
  },
  required: ['query'],
};

export const EXECUTE_TOOL_SCHEMA: ToolParametersSchema = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Exact name of the non-MCP tool to execute. Use execute_mcp for MCP tools.' },
    args: {
      type: 'object',
      description:
        'Arguments to pass to the tool. Use search_tools with include_schema=true to discover the required arguments. Use execute_mcp for MCP tools.',
      additionalProperties: true,
    },
    arguments: {
      type: 'object',
      description: 'Alias for args. Use this when the model emits tool arguments under the common MCP arguments field.',
      additionalProperties: true,
    },
    parameters: {
      type: 'object',
      description: 'Alias for args. Use this only if the model emits tool arguments under parameters.',
      additionalProperties: true,
    },
  },
  required: ['name'],
};

export const FIND_MCP_SCHEMA: ToolParametersSchema = {
  type: 'object',
  properties: {
    query: {
      type: 'string',
      description: 'Search term to find MCP tools by server name, tool name or description',
    },
    include_schema: {
      type: 'boolean',
      description: 'If true, includes the full parameters schema for each MCP tool in the result.',
    },
  },
  required: ['query'],
};

export const EXECUTE_MCP_SCHEMA: ToolParametersSchema = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Exact MCP tool name to execute, as returned by find_mcp' },
    args: {
      type: 'object',
      description: 'Arguments to pass to the MCP tool. Use find_mcp with include_schema=true to discover the required arguments.',
      additionalProperties: true,
    },
    arguments: {
      type: 'object',
      description: 'Alias for args. Use this when the model emits MCP arguments under the common MCP arguments field.',
      additionalProperties: true,
    },
    parameters: {
      type: 'object',
      description: 'Alias for args. Use this only if the model emits MCP tool arguments under parameters.',
      additionalProperties: true,
    },
  },
  required: ['name'],
};

export const DiscoveryTools: Record<string, ToolDefinition> = {
  search_tools: {
    name: 'search_tools',
    description:
      'Search for available tools by keyword. Returns matching tool names and descriptions. Use include_schema=true to also get the parameters schema needed for execute_tool.',
    group: 'discovery',
    parametersSchema: SEARCH_TOOLS_SCHEMA,
  },
  execute_tool: {
    name: 'execute_tool',
    description:
      'Execute a non-MCP tool by its exact name with the given arguments. First use search_tools to discover available tools and their schemas. For MCP tools discovered with find_mcp, use execute_mcp instead.',
    group: 'discovery',
    parametersSchema: EXECUTE_TOOL_SCHEMA,
  },
  find_mcp: {
    name: 'find_mcp',
    description:
      'Search for MCP tools available to this agent through attached MCP servers. Returns matching MCP tool names and descriptions. Use include_schema=true when you need arguments for execute_mcp.',
    group: 'discovery',
    parametersSchema: FIND_MCP_SCHEMA,
  },
  execute_mcp: {
    name: 'execute_mcp',
    description:
      'Execute an MCP tool by its exact name with the given arguments. First use find_mcp to discover available MCP tools and schemas, then call execute_mcp with the MCP tool name returned by find_mcp.',
    group: 'discovery',
    parametersSchema: EXECUTE_MCP_SCHEMA,
  },
};
