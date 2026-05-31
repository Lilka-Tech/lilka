// @ts-nocheck
export type ConsoleToolCatalogItem = {
  id: string;
  name: string;
  source?: string | null;
  groupId?: string | null;
  group?: { id?: string | null; slug?: string | null } | null;
};

const MCP_TOOL_GROUP = 'mcp';
const INSTRUCTION_SOURCE = 'instruction';
const RUNTIME_TOOL_NAMES = new Set([
  'search_tools',
  'execute_tool',
  'find_mcp',
  'execute_mcp',
  'progressive_tool_instructions',
  'progressive_skill_instructions',
  'progressive_mcp_instructions',
]);
const SKILL_ACCESS_TOOL_NAMES = new Set(['search_skills', 'read_skill', 'execute_skill_script']);

export function normalizeMcpToolPrefix(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '_');
}

export function filterConsoleToolCatalog<TTool extends ConsoleToolCatalogItem>(tools: TTool[], mcpNames: string[]): TTool[] {
  const mcpPrefixes = new Set(mcpNames.map(normalizeMcpToolPrefix).filter(Boolean));
  return tools.filter((tool) => !isHiddenCatalogTool(tool, mcpPrefixes));
}

function isHiddenCatalogTool(tool: ConsoleToolCatalogItem, mcpPrefixes: Set<string>): boolean {
  if (RUNTIME_TOOL_NAMES.has(tool.name)) return true;
  if (SKILL_ACCESS_TOOL_NAMES.has(tool.name)) return true;
  if (tool.source?.toLowerCase() === INSTRUCTION_SOURCE) return true;
  return isMcpToolCatalogItem(tool, mcpPrefixes);
}

function isMcpToolCatalogItem(tool: ConsoleToolCatalogItem, mcpPrefixes: Set<string>): boolean {
  if (tool.name === 'find_mcp' || tool.name === 'execute_mcp') return true;
  if (tool.source?.toLowerCase() === MCP_TOOL_GROUP) return true;
  if (tool.group?.slug?.toLowerCase() === MCP_TOOL_GROUP) return true;
  if (tool.groupId || tool.group?.id) return false;

  const toolName = tool.name.toLowerCase();
  return Array.from(mcpPrefixes).some((prefix) => toolName.startsWith(`${prefix}_`));
}
