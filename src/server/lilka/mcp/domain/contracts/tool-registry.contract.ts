import type { ToolDefinition } from '../dtos/mcp.dto';

export abstract class ToolRegistryContract {
  abstract register(name: string, definition: ToolDefinition): void;
  abstract unregister(name: string): void;
}
