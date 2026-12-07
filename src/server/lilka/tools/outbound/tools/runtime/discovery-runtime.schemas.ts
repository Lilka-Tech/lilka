import type { ToolParametersSchema } from '../../../domain/types/tool.types';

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
    name: { type: 'string', description: 'Exact name of the tool to execute, as returned by search_tools.' },
    args: {
      type: 'object',
      description: 'Arguments to pass to the tool. Use search_tools with include_schema=true to discover the required arguments.',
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
