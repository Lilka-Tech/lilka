import type { ToolDefinition, ToolParametersSchema } from '../../../domain/types/tool.types';
import { EXECUTE_TOOLS_SCHEMA, LIST_TOOLS_SCHEMA, SEARCH_TOOLS_SCHEMA } from './discovery-runtime.schemas';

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
  list_tools: defineDiscoveryProxy(
    'list_tools',
    'Browse permitted tool groups (when `group` is omitted) or list tools inside a specific group (when `group` is provided). Supports optional `query` filtering, `offset`/`limit` pagination, and `format: "typescript" | "summary" | "json_schema"` (defaults to `"typescript"`, or `"json_schema"` when `include_schema: true`). Always returns bounded JSON with zero mid-JSON truncation.',
    LIST_TOOLS_SCHEMA,
  ),
  search_tools: defineDiscoveryProxy(
    'search_tools',
    'Search for available tools (including attached MCP servers) using keywords, inline directives (group:, pack:, tag:, name:, mcp:), regex, or exact `names: [...]` batch lookup. Supports `offset`/`limit` pagination and `format: "typescript" | "summary" | "json_schema"` (defaults to `"typescript"`, or `"json_schema"` when `include_schema: true`). Always returns `{ tools, total, offset, hasMore, nextOffset?, groups?, matchMode, error? }` with zero mid-JSON truncation.',
    SEARCH_TOOLS_SCHEMA,
  ),
  execute_tools: defineDiscoveryProxy(
    'execute_tools',
    'Execute any discoverable native or MCP tool by exact `name` and `args`, or set `code_mode: true` with `code` to chain or parallelize multiple authorized `await tools.<name>(args)` calls and return a compact summary. First use `list_tools` or `search_tools` to discover available tools and their TypeScript signatures.',
    EXECUTE_TOOLS_SCHEMA,
  ),
};

export const DiscoveryTools = MetaDiscoveryTools;
