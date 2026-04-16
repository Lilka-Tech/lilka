import { ToolRegistryAdapter as ToolRegistry } from '../../../adapters/tool-registry.adapter';
import { WorkspaceToolSchemas } from './workspace.tools';

export type ToolArgs = Record<string, unknown>;
export type ToolResult = unknown;

export abstract class BaseWorkspaceTools {
  constructor(protected readonly toolRegistry: ToolRegistry) {}

  protected register<TArgs extends ToolArgs>(
    name: string,
    execute: (args: TArgs) => Promise<ToolResult>,
  ): void {
    const schema = WorkspaceToolSchemas[name];
    if (!schema) return;
    this.toolRegistry.register(name, {
      ...schema,
      execute: execute as (args: ToolArgs) => Promise<ToolResult>,
    });
  }

  abstract registerAll(): void | Promise<void>;
}
