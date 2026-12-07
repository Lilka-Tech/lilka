import type { ToolDefinition, ToolParametersSchema } from '../../../domain/types/tool.types';
import { EXECUTE_TOOL_SCHEMA, SEARCH_TOOLS_SCHEMA } from './discovery-runtime.schemas';

function defineDiscoveryProxy(name: string, description: string, parametersSchema: ToolParametersSchema): ToolDefinition {
  return {
    name,
    description,
    group: 'discovery',
    parametersSchema,
    persist: false,
    executeIn: 'discovery',
  };
}

export const MetaDiscoveryTools: Record<string, ToolDefinition> = {
  search_tools: defineDiscoveryProxy(
    'search_tools',
    'Search for available tools by keyword, including tools supplied by attached MCP servers. Returns matching tool names and descriptions. Use include_schema=true to also get the parameters schema needed for execute_tool.',
    SEARCH_TOOLS_SCHEMA,
  ),
  execute_tool: defineDiscoveryProxy(
    'execute_tool',
    'Execute any discoverable tool by its exact name with the given arguments, whether it is a native tool or an MCP tool from an attached server. First use search_tools to discover available tools and their schemas.',
    EXECUTE_TOOL_SCHEMA,
  ),
};

export const DiscoveryTools = MetaDiscoveryTools;
