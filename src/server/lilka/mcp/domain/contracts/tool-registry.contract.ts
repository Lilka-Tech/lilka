import type { ToolDefinition } from '../types/tool-definition.type';

export abstract class ToolRegistryContract {
  abstract register(name: string, definition: ToolDefinition): void;
  abstract unregister(name: string): void;
}
