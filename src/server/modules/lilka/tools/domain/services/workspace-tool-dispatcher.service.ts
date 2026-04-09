import { Injectable } from '@nestjs/common';
import { ToolRegistry } from '../../outbound/ports/tool.registry';
import type { ToolDefinition } from '../types/tool.type';

@Injectable()
export class WorkspaceToolDispatcher {
  private workspaceTools: Map<string, ToolDefinition> | null = null;

  constructor(private readonly toolRegistry: ToolRegistry) {}

  /**
   * Lazy init: workspace tools are registered into ToolRegistry during
   * onApplicationBootstrap (by WorkspaceToolsProvider). The dispatcher
   * is constructed before that, so we build the map on first access.
   */
  private getMap(): Map<string, ToolDefinition> {
    if (!this.workspaceTools) {
      this.workspaceTools = new Map();
      for (const tool of this.toolRegistry.values()) {
        if (tool.group === 'workspace') {
          this.workspaceTools.set(tool.name, tool);
        }
      }
    }
    return this.workspaceTools;
  }

  has(name: string): boolean {
    return this.getMap().has(name);
  }

  getSchema(name: string): ToolDefinition | null {
    return this.getMap().get(name) ?? null;
  }

  async execute(name: string, args: Record<string, unknown>): Promise<unknown> {
    const tool = this.getMap().get(name);
    if (!tool || !tool.execute) {
      throw new Error(`Workspace tool "${name}" not found or has no execute handler`);
    }
    return tool.execute(args);
  }

  listAll(): ToolDefinition[] {
    return Array.from(this.getMap().values());
  }
}
