import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ToolRegistryContract } from '../contracts/tool-registry.contract';
import type { ToolDefinition } from '../types/tool.types';
import { WORKSPACE_TOOL_GROUP } from '../types/tool.types';

@Injectable()
export class WorkspaceToolDispatcher {
  private workspaceTools: Map<string, ToolDefinition> | null = null;

  constructor(
    @InjectPinoLogger(WorkspaceToolDispatcher.name)
    private readonly logger: PinoLogger,
    private readonly toolRegistry: ToolRegistryContract,
  ) {}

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
    const result = this.getMap().has(name);
    this.logger.info(`WorkspaceToolDispatcher.has name="${name}" result=${result}`);
    return result;
  }

  getSchema(name: string): ToolDefinition | null {
    const result = this.getMap().get(name);
    this.logger.info(`WorkspaceToolDispatcher.getSchema name="${name}" found=${!!result}`);
    return result ?? null;
  }

  async execute(name: string, args: Record<string, unknown>, abortSignal?: AbortSignal): Promise<unknown> {
    this.logger.info(`WorkspaceToolDispatcher.execute name="${name}"`);
    const tool = this.getMap().get(name);
    if (!tool || !tool.execute) {
      throw new Error(`Workspace tool "${name}" not found or has no execute handler`);
    }
    return tool.execute(args, abortSignal);
  }

  listAll(): ToolDefinition[] {
    const result = Array.from(this.getMap().values());
    this.logger.info(`WorkspaceToolDispatcher.listAll count=${result.length}`);
    return result;
  }
}
