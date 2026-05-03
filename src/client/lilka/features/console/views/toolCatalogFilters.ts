export type ConsoleToolCatalogItem = {
  id: string;
  name: string;
  source?: string | null;
  groupId?: string | null;
  group?: { id?: string | null; slug?: string | null } | null;
};

const MCP_TOOL_GROUP = 'mcp';
const MCP_DISPATCH_TOOL_NAMES = new Set(['find_mcp', 'execute_mcp']);

export function normalizeMcpToolPrefix(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '_');
}

export function filterConsoleToolCatalog<TTool extends ConsoleToolCatalogItem>(tools: TTool[], mcpNames: string[]): TTool[] {
  const mcpPrefixes = new Set(mcpNames.map(normalizeMcpToolPrefix).filter(Boolean));
  return tools.filter((tool) => !isMcpToolCatalogItem(tool, mcpPrefixes));
}

function isMcpToolCatalogItem(tool: ConsoleToolCatalogItem, mcpPrefixes: Set<string>): boolean {
  if (MCP_DISPATCH_TOOL_NAMES.has(tool.name)) return true;
  if (tool.source?.toLowerCase() === MCP_TOOL_GROUP) return true;
  if (tool.group?.slug?.toLowerCase() === MCP_TOOL_GROUP) return true;
  if (tool.groupId || tool.group?.id) return false;

  const toolName = tool.name.toLowerCase();
  return Array.from(mcpPrefixes).some((prefix) => toolName.startsWith(`${prefix}_`));
}
