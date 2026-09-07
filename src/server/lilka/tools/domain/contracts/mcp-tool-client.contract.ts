import type { ToolParametersSchema } from '../types/tool.types';

export type McpToolDescriptor = {
  name: string;
  mcpId?: string;
  sourceName?: string;
  description: string;
  parametersSchema: ToolParametersSchema;
};

export abstract class McpToolClientContract {
  abstract listTools(mcpNames: string[]): Promise<McpToolDescriptor[]>;

  abstract executeTool(name: string, args: Record<string, unknown>, abortSignal?: AbortSignal, mcpId?: string): Promise<unknown>;
}
