import type { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import type { ToolDefinition } from '../../domain/types/tool.types';

export function registerTool(registry: ToolRegistryContract, tool: ToolDefinition): void {
  registry.register(tool.name, tool);
}

export function registerTools(registry: ToolRegistryContract, tools: ToolDefinition[]): void {
  for (const tool of tools) {
    registerTool(registry, tool);
  }
}
