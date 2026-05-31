import type { ToolDefinition } from '../../../domain/types/tool.types';

export function isRuntimeCatalogTool(tool: ToolDefinition): boolean {
  if (tool.executeIn === 'discovery') return true;
  if (tool.dbSource === 'instruction') return true;
  if (tool.group === 'discovery') return true;
  return false;
}
