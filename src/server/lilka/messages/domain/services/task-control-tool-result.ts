import { isAdvisorToolName } from '@/server/lilka/tools/domain/services/advisor-tool-name';
import type { StoredStreamPart } from '@/server/shared/types/message-generation.type';

/** Control changes only after a correlated, successful result from a configured agent tool. */
export function hasSuccessfulAdvisorTransfer({
  steps,
}: {
  steps: Array<{ toolCalls?: Array<{ toolName: string; toolCallId: string }>; toolResults?: Array<{ toolName: string; toolCallId: string; output: unknown }> }>;
}): boolean {
  const last = steps.at(-1);
  return Boolean(
    last?.toolCalls?.some(
      (call) =>
        isAdvisorToolName(call.toolName) &&
        last.toolResults?.some((result) => {
          if (result.toolCallId !== call.toolCallId || result.toolName !== call.toolName || !result.output || typeof result.output !== 'object') return false;
          const output = result.output as { control?: string; controlOwnerId?: string; advisorId?: string; error?: string };
          return output.control === 'transfer' && Boolean(output.advisorId) && output.controlOwnerId === output.advisorId && !output.error;
        }),
    ),
  );
}

/** Stop only after the runtime acknowledges routing, never on a model request alone. */
export function hasSuccessfulTaskHandoff({
  steps,
}: {
  steps: Array<{
    toolCalls?: Array<{ toolName: string; toolCallId: string }>;
    toolResults?: Array<{ toolName: string; toolCallId: string; output: unknown }>;
  }>;
}): boolean {
  const last = steps.at(-1);
  return !!last?.toolCalls?.some(
    (call) =>
      call.toolName === 'send_task' &&
      last.toolResults?.some((result) => result.toolName === 'send_task' && result.toolCallId === call.toolCallId && isSuccessfulToolOutput(result.output)),
  );
}

export function hasSuccessfulCorrelatedToolResult(parts: StoredStreamPart[], call: StoredStreamPart, toolName: string): boolean {
  const callIndex = parts.indexOf(call);
  if (callIndex < 0) return false;
  const callId = typeof call.toolCallId === 'string' && call.toolCallId ? call.toolCallId : null;
  for (let index = callIndex + 1; index < parts.length; index += 1) {
    const candidate = parts[index];
    if (candidate.type === 'tool-call' && (!callId || candidate.toolCallId === callId)) break;
    if (candidate.type === 'tool-error' && (callId ? candidate.toolCallId === callId : candidate.toolName === toolName)) return false;
    if (candidate.type !== 'tool-result' || !('output' in candidate)) continue;
    const correlated = callId ? candidate.toolCallId === callId : candidate.toolName === toolName;
    if (!correlated) continue;
    return isSuccessfulToolOutput(candidate.output);
  }
  return false;
}

function isSuccessfulToolOutput(output: unknown): boolean {
  if (typeof output === 'string') {
    try {
      return isSuccessfulToolOutput(JSON.parse(output));
    } catch {
      return false;
    }
  }
  return Boolean(output && typeof output === 'object' && (output as { success?: unknown }).success === true);
}

/** A discovery submit is terminal only after its actual execute_tool result acknowledges it. */
export function acceptedDiscoverySubmission(call: { toolName: string; input?: unknown } | undefined, output: unknown): string | undefined {
  if (call?.toolName !== 'execute_tool' || !call.input || typeof call.input !== 'object' || (call.input as { name?: unknown }).name !== 'submit_result')
    return undefined;
  if (!output || typeof output !== 'object') return undefined;
  const result = output as { accepted?: unknown; result?: unknown };
  return result.accepted === true && typeof result.result === 'string' && result.result.trim() ? result.result : undefined;
}
export function hasAcceptedDiscoverySubmission({
  steps,
}: {
  steps: Array<{
    toolCalls?: Array<{ toolName: string; toolCallId: string; input?: unknown }>;
    toolResults?: Array<{ toolName: string; toolCallId: string; output: unknown }>;
  }>;
}): boolean {
  const last = steps.at(-1);
  return Boolean(
    last?.toolCalls?.some((call) =>
      last.toolResults?.some(
        (result) =>
          result.toolCallId === call.toolCallId && result.toolName === call.toolName && acceptedDiscoverySubmission(call, result.output) !== undefined,
      ),
    ),
  );
}
