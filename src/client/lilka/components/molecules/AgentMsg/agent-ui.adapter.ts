import type { ToolUiState } from '@/client/lilka/components/vendor/ai-elements';
import { extractStructuredToolErrorMessage } from '@/client/lilka/utils/infer-tool-output-status';
import { collectPresentationSecrets, formatProtectedToolPayload, redactPresentationText } from '@/shared/helpers/presentation-redaction.helper';
import type { AgentMsgToolCall } from './AgentMsg.helpers';

export interface ProtectedToolCallModel {
  toolCall: AgentMsgToolCall;
  uiState: ToolUiState;
  errorSummary: string | null;
  durationLabel: string | null;
}

export function resolveToolUiState(toolCall: AgentMsgToolCall, errorSummary: string | null): ToolUiState {
  if (toolCall.awaitingConfirmation) return 'approval-requested';
  if (toolCall.status === 'denied') return 'output-denied';
  if (toolCall.status === 'error' || Boolean(errorSummary)) return 'output-error';
  if (toolCall.status === 'done' || toolCall.out !== undefined) return 'output-available';
  if (toolCall.input.trim().length > 0) return 'input-available';
  return 'input-streaming';
}

export function formatToolDuration(startedAt?: string, completedAt?: string): string | null {
  if (!startedAt || !completedAt) return null;
  const start = Date.parse(startedAt);
  const end = Date.parse(completedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  const elapsedMs = end - start;
  if (elapsedMs < 1000) return `${elapsedMs}ms`;
  return `${(elapsedMs / 1000).toFixed(1)}s`;
}

export function buildProtectedToolCallModel(rawToolCall: AgentMsgToolCall, inheritedSecrets: readonly string[] = []): ProtectedToolCallModel {
  const secrets = [...new Set([...inheritedSecrets, ...collectPresentationSecrets(rawToolCall.input)])].sort((left, right) => right.length - left.length);
  const toolCall: AgentMsgToolCall = {
    ...rawToolCall,
    name: redactPresentationText(rawToolCall.name, secrets),
    input: formatProtectedToolPayload(rawToolCall.input, secrets),
    out: rawToolCall.out === undefined ? undefined : formatProtectedToolPayload(rawToolCall.out, secrets),
    errorMessage: rawToolCall.errorMessage ? redactPresentationText(rawToolCall.errorMessage, secrets) : undefined,
  };
  const rawError = toolCall.errorMessage ?? extractStructuredToolErrorMessage(toolCall.out) ?? null;
  const errorSummary = rawError ? redactPresentationText(rawError, secrets) : null;
  const uiState = resolveToolUiState(toolCall, errorSummary);
  const durationLabel = formatToolDuration(toolCall.startedAt, toolCall.completedAt);
  return { toolCall, uiState, errorSummary, durationLabel };
}
