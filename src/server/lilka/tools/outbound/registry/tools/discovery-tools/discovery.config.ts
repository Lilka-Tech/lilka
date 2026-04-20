import type { ToolDefinition, ToolParametersSchema } from '@server/lilka/tools/domain/types/tool.type';

export const SEARCH_TOOLS_SCHEMA: ToolParametersSchema = {
  type: 'object',
  properties: {
    query: {
      type: 'string',
      description: 'Search term to find tools by name or description',
    },
    // biome-ignore lint/style/useNamingConvention: external LLM tool JSON schema property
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
    name: { type: 'string', description: 'Exact name of the tool to execute' },
    args: {
      type: 'object',
      description: 'Arguments to pass to the tool. Use search_tools with include_schema=true to discover the required arguments.',
      additionalProperties: true,
    },
  },
  required: ['name', 'args'],
};

export const DiscoveryTools: Record<string, ToolDefinition> = {
  // biome-ignore lint/style/useNamingConvention: external LLM tool name exposed to the agent
  search_tools: {
    name: 'search_tools',
    description:
      'Search for available tools by keyword. Returns matching tool names and descriptions. Use include_schema=true to also get the parameters schema needed for execute_tool.',
    group: 'discovery',
    parametersSchema: SEARCH_TOOLS_SCHEMA,
  },
  // biome-ignore lint/style/useNamingConvention: external LLM tool name exposed to the agent
  execute_tool: {
    name: 'execute_tool',
    description: 'Execute a tool by its exact name with the given arguments. First use search_tools to discover available tools and their schemas.',
    group: 'discovery',
    parametersSchema: EXECUTE_TOOL_SCHEMA,
  },
};
