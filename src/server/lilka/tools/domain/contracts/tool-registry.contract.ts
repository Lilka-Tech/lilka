import type { ToolDefinition } from '../types/tool.types';

export abstract class ToolRegistryContract {
  abstract get(name: string): ToolDefinition | undefined;
  abstract getAll(): Record<string, ToolDefinition>;
  abstract register(name: string, definition: ToolDefinition): void;
  abstract unregister(name: string): void;
  abstract values(): ToolDefinition[];
}
