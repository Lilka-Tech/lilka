import { Injectable } from '@nestjs/common';
import { ToolRegistryContract } from '../contracts/tool-registry.contract';
import type { ToolDefinition } from '../types/tool.type';
import { WORKSPACE_TOOL_GROUP } from '../types/tool-groups.const';

@Injectable()
export class WorkspaceToolDispatcher {
  // Lazy init to avoid circular DI at bootstrap: workspace tools are
  // registered into ToolRegistry during onApplicationBootstrap by
  // WorkspaceToolsProvider, which happens after this service is constructed.
  private workspaceTools: Map<string, ToolDefinition> | null = null;

  constructor(private readonly toolRegistry: ToolRegistryContract) {}

  private getMap(): Map<string, ToolDefinition> {
    if (!this.workspaceTools) {
      this.workspaceTools = new Map();
      for (const tool of this.toolRegistry.values()) {
        if (tool.group === WORKSPACE_TOOL_GROUP) {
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
