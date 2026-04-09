export type AppStreamTextDelta = {
  type: 'text-delta';
  text?: string;
  textDelta?: string;
  delta?: string;
};

export type AppStreamReasoningStart = {
  type: 'reasoning-start';
};

export type AppStreamReasoningDelta = {
  type: 'reasoning-delta';
  text?: string;
  textDelta?: string;
  delta?: string;
};

export type AppStreamReasoningEnd = {
  type: 'reasoning-end';
};

export type AppStreamToolCall = {
  type: 'tool-call';
  toolName: string;
  args?: unknown;
  input?: unknown;
};

export type AppStreamToolResult = {
  type: 'tool-result';
  toolName: string;
  result?: unknown;
};

export type AppStreamError = {
  type: 'error';
  error?: unknown;
  errorText?: string;
};

export type SharedSubagentStreamEvent =
  | { type: 'subagent-start'; subagentId: string; depth: number; role: string }
  | { type: 'subagent-text-delta'; subagentId: string; depth: number; text: string }
  | { type: 'subagent-tool-call'; subagentId: string; depth: number; toolName: string; args: unknown }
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

export type AppStreamEvent =
  | AppStreamTextDelta
  | AppStreamReasoningStart
  | AppStreamReasoningDelta
  | AppStreamReasoningEnd
  | AppStreamToolCall
  | AppStreamToolResult
  | AppStreamError
  | AppStreamToolApprovalRequest;

export type QualityGateResultEvent = {
  type: 'quality-gate-result';
  stepId: string;
  passed: boolean;
  feedback: string;
  attempt: number;
  maxRetries: number;
  returnToStepId?: string;
};

export type AppExecutionStreamChunk = AppStreamEvent | SharedSubagentStreamEvent | AppStreamToolApprovalRequest;

export function getStreamText(
  chunk: AppStreamTextDelta | AppStreamReasoningDelta,
): string {
  return chunk.textDelta ?? chunk.delta ?? chunk.text ?? '';
}
