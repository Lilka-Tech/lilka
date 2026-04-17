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
  | { type: 'subagent-error'; subagentId: string; depth: number; error: string };

export type AppStreamToolApprovalRequest = {
  type: 'tool-approval-request';
  requestId: string;
  taskId: string;
  toolName: string;
  args: Record<string, unknown>;
};

export type ToolApprovalResponse = {
  requestId: string;
  approved: boolean;
};

export type QualityGateResultEvent = {
  type: 'quality-gate-result';
  stepId: string;
  passed: boolean;
  feedback: string;
  attempt: number;
  maxRetries: number;
  returnToStepId?: string;
};
