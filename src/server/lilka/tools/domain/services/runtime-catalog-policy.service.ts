import type { ToolDefinition } from '../types/tool.types';

export class RuntimeCatalogPolicy {
  static isRuntimeCatalogTool(tool: ToolDefinition): boolean {
    if (tool.executeIn === 'discovery') return true;
    if (tool.dbSource === 'instruction') return true;
    if (tool.group === 'discovery') return true;
    return false;
  }
}
