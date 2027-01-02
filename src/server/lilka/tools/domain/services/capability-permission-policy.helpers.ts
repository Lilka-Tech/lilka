import type { ToolDefinition } from '../types/tool.types';

export const NON_SELECTABLE_TOOL_NAMES = new Set([
  'list_tools',
  'search_tools',
  'execute_tools',
  'execute_tool',
  'execute',
  'find_mcp',
  'execute_mcp',
  'search_skills',
  'read_skill',
  'execute_skill_script',
  'check_process',
  'await_process',
]);

export function isToolPermissionSelectable(entityExists: boolean, definition: ToolDefinition | undefined): boolean {
  return entityExists && Boolean(definition) && definition?.dbSource !== 'instruction' && !NON_SELECTABLE_TOOL_NAMES.has(definition?.name ?? '');
}
