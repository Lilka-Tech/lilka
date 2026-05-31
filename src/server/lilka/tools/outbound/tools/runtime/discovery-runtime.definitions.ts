import type { ToolDefinition, ToolParametersSchema } from '../../../domain/types/tool.types';
import { EXECUTE_MCP_SCHEMA, EXECUTE_TOOL_SCHEMA, FIND_MCP_SCHEMA, SEARCH_TOOLS_SCHEMA } from './discovery-runtime.schemas';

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
    'Search for available tools by keyword. Returns matching tool names and descriptions. Use include_schema=true to also get the parameters schema needed for execute_tool.',
    SEARCH_TOOLS_SCHEMA,
  ),
  execute_tool: defineDiscoveryProxy(
    'execute_tool',
    'Execute a non-MCP tool by its exact name with the given arguments. First use search_tools to discover available tools and their schemas. For MCP tools discovered with find_mcp, use execute_mcp instead.',
    EXECUTE_TOOL_SCHEMA,
  ),
  find_mcp: defineDiscoveryProxy(
    'find_mcp',
    'Search for MCP tools available to this agent through attached MCP servers. Returns matching MCP tool names and descriptions. Use include_schema=true when you need arguments for execute_mcp.',
    FIND_MCP_SCHEMA,
  ),
  execute_mcp: defineDiscoveryProxy(
    'execute_mcp',
    'Execute an MCP tool by its exact name with the given arguments. First use find_mcp to discover available MCP tools and schemas, then call execute_mcp with the MCP tool name returned by find_mcp.',
    EXECUTE_MCP_SCHEMA,
  ),
};

export const DiscoveryTools = MetaDiscoveryTools;
