import { isAdvisorToolName } from '@/server/lilka/tools/domain/services/advisor-tool-name';
import type { StoredStreamPart } from '@/server/shared/types/message-generation.type';
import { readSubagentControl } from '@/server/shared/types/subagent-control';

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

const PROXY_EXECUTE_TOOL_NAMES = new Set(['execute_tools', 'execute_tool']);

function asInputRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function isSendTaskInvocation(toolName: string, input: unknown): boolean {
  if (toolName === 'send_task') return true;
  if (!PROXY_EXECUTE_TOOL_NAMES.has(toolName)) return false;
  const record = asInputRecord(input);
  return Boolean(record && record.code_mode !== true && record.name === 'send_task');
}

/** Matches both direct `send_task` calls and single-tool `execute_tools({ name: "send_task" })` calls. */
export function isDirectOrWrappedSendTaskCall(part: StoredStreamPart): boolean {
  return part.type === 'tool-call' && typeof part.toolName === 'string' && isSendTaskInvocation(part.toolName, part.input);
}

/** True when any direct or `execute_tools`-wrapped `send_task` call received a correlated successful result. */
export function hasSuccessfulSendTaskHandoff(parts: StoredStreamPart[]): boolean {
  return parts.some((part) => isDirectOrWrappedSendTaskCall(part) && hasSuccessfulCorrelatedToolResult(parts, part, String(part.toolName)));
}

/** Stop only after the runtime acknowledges routing, never on a model request alone. */
export function hasSuccessfulTaskHandoff({
  steps,
}: {
  steps: Array<{
    toolCalls?: Array<{ toolName: string; toolCallId: string; input?: unknown }>;
    toolResults?: Array<{ toolName: string; toolCallId: string; output: unknown }>;
  }>;
}): boolean {
  const last = steps.at(-1);
  return !!last?.toolCalls?.some(
    (call) =>
      isSendTaskInvocation(call.toolName, call.input) &&
      last.toolResults?.some((result) => result.toolName === call.toolName && result.toolCallId === call.toolCallId && isSuccessfulToolOutput(result.output)),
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

export function extractHookBlockedToolReason(output: unknown): string | undefined {
  if (typeof output === 'string') {
    try {
      return extractHookBlockedToolReason(JSON.parse(output));
    } catch {
      return undefined;
    }
  }
  if (!output || typeof output !== 'object') return undefined;
  const record = output as { code?: unknown; error?: unknown };
  if (record.code !== 'HOOK_BLOCKED') return undefined;
  return typeof record.error === 'string' && record.error.trim() ? record.error.trim() : 'Tool execution blocked by lifecycle hook';
}

/** Stop immediately in send_task-only mode when a lifecycle hook blocks send_task so traversal can unlock full tools. */
export function hasBlockedTaskHandoff({
  steps,
}: {
  steps: Array<{
    toolCalls?: Array<{ toolName: string; toolCallId: string; input?: unknown }>;
    toolResults?: Array<{ toolName: string; toolCallId: string; output: unknown }>;
  }>;
}): boolean {
  const last = steps.at(-1);
  return Boolean(
    last?.toolCalls?.some(
      (call) =>
        isSendTaskInvocation(call.toolName, call.input) &&
        last.toolResults?.some(
          (result) => result.toolName === call.toolName && result.toolCallId === call.toolCallId && extractHookBlockedToolReason(result.output) !== undefined,
        ),
    ),
  );
}

export function findLastBlockedSendTaskReason(parts: readonly StoredStreamPart[]): string | undefined {
  for (let callIndex = parts.length - 1; callIndex >= 0; callIndex -= 1) {
    const call = parts[callIndex];
    if (!isDirectOrWrappedSendTaskCall(call)) continue;
    const toolName = String(call.toolName);
    const callId = typeof call.toolCallId === 'string' && call.toolCallId ? call.toolCallId : null;
    for (let index = callIndex + 1; index < parts.length; index += 1) {
      const candidate = parts[index];
      if (candidate.type === 'tool-call' && (!callId || candidate.toolCallId === callId)) break;
      if (candidate.type !== 'tool-result' || !('output' in candidate)) continue;
      const correlated = callId ? candidate.toolCallId === callId : candidate.toolName === toolName;
      if (!correlated) continue;
      const reason = extractHookBlockedToolReason(candidate.output);
      if (reason) return reason;
      break;
    }
  }
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const candidate = parts[index];
    if (candidate.type === 'tool-result' && candidate.toolName === 'send_task' && 'output' in candidate) {
      const reason = extractHookBlockedToolReason(candidate.output);
      if (reason) return reason;
    }
  }
  return undefined;
}

/**
 * A submit is terminal only after its actual tool result acknowledges it. The
 * control envelope is read uniformly from a direct call or an execute_tool call.
 */
export function acceptedDiscoverySubmission(call: { toolName: string; input?: unknown } | undefined, output: unknown): string | undefined {
  const control = readSubagentControl(call, output);
  return control?.control === 'submit_result' ? control.result : undefined;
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
