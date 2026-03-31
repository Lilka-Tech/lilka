export type SubagentStreamEvent =
  | { type: 'subagent-start'; subagentId: string; depth: number; role: string }
  | { type: 'subagent-text-delta'; subagentId: string; depth: number; text: string }
  | {
      type: 'subagent-tool-call';
      subagentId: string;
      depth: number;
      toolName: string;
      args: unknown;
    }
  | { type: 'subagent-done'; subagentId: string; depth: number; result: string }
  | { type: 'subagent-error'; subagentId: string; depth: number; error: string }
  | {
      type: 'agent-usage';
      agentId: string;
      modelId: string;
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
    };
