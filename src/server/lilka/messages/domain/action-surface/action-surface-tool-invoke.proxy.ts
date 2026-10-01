import type { DomainToolSet } from '@/server/shared/types/message-generation.type';

export type ToolInvokeProxy = {
  invoke(toolName: string, args: Record<string, unknown>): Promise<unknown>;
};

export function createToolInvokeProxy(tools: DomainToolSet, allowedToolNames: string[]): ToolInvokeProxy {
  const allowed = new Set(allowedToolNames);
  return {
    async invoke(toolName, args) {
      if (!allowed.has(toolName)) throw new Error(`Tool is not allowlisted for this action surface: ${toolName}`);
      const tool = tools[toolName];
      if (!tool?.execute) throw new Error(`Tool is unavailable: ${toolName}`);
      return tool.execute(args);
    },
  };
}
