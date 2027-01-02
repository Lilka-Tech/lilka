import type { ConversationMessageProvenance, SubagentDeliveryReceipt } from './message-generation.type';

/**
 * Structured control returned by the subagent verbs. The generation loop reacts
 * to this envelope instead of hard-coding each verb: a submit ends the turn, an
 * ask pauses it, a message reports its durable delivery.
 *
 * The envelope may arrive as the direct tool result or nested inside an
 * `execute_tools` / `execute_tool` result, depending on how the verb was delivered to the model.
 */
export type SubagentControl =
  | { control: 'submit_result'; accepted: true; result: string }
  | { control: 'ask_parent'; questionId: string; question: string; context?: string; status: 'pending' }
  | {
      control: 'message_subagent';
      receiptId?: string;
      executionStatus?: SubagentDeliveryReceipt['executionStatus'];
      conversationMessage?: ConversationMessageProvenance;
    };

/** Verb that produces each control envelope. */
// biome-ignore-start lint/style/useNamingConvention: control tags mirror the snake_case tool names.
const VERB_BY_CONTROL: Record<SubagentControl['control'], readonly string[]> = {
  submit_result: ['submit_result'],
  ask_parent: ['ask_parent'],
  message_subagent: ['message_subagent'],
};
// biome-ignore-end lint/style/useNamingConvention: control tags mirror the snake_case tool names.

/** The verb addressed by a direct call or by the inner name of an execute_tools / execute_tool call. */
export function subagentVerbOf(call: { toolName: string; input?: unknown }): string {
  if ((call.toolName === 'execute_tools' || call.toolName === 'execute_tool') && call.input && typeof call.input === 'object') {
    const record = call.input as Record<string, unknown>;
    if (record.code_mode === true) return '';
    return typeof record.name === 'string' ? record.name : '';
  }
  return call.toolName;
}

function isSubagentControl(value: unknown): value is SubagentControl {
  if (!value || typeof value !== 'object') return false;
  const control = (value as { control?: unknown }).control;
  return control === 'submit_result' || control === 'ask_parent' || control === 'message_subagent';
}

/**
 * Reads and validates the control envelope carried by a subagent tool result.
 * Returns undefined for ordinary results, mismatched verbs and malformed
 * envelopes, so a model cannot claim a control the tool did not produce.
 */
export function readSubagentControl(call: { toolName: string; input?: unknown } | undefined, output: unknown): SubagentControl | undefined {
  if (!call || !output || typeof output !== 'object' || Array.isArray(output)) return undefined;
  const verb = subagentVerbOf(call);
  const value = output as Record<string, unknown>;
  const declaredControl = isSubagentControl(value) ? value.control : undefined;
  if (declaredControl && !VERB_BY_CONTROL[declaredControl].includes(verb)) return undefined;

  if (verb === 'submit_result') {
    if (value.accepted !== true || typeof value.result !== 'string' || !value.result.trim()) return undefined;
    return { control: 'submit_result', accepted: true, result: value.result };
  }
  if (verb === 'ask_parent') {
    if (typeof value.questionId !== 'string' || !value.questionId || typeof value.question !== 'string' || !value.question.trim()) return undefined;
    return {
      control: 'ask_parent',
      questionId: value.questionId,
      question: value.question,
      ...(typeof value.context === 'string' && value.context.trim() ? { context: value.context } : {}),
      status: 'pending',
    };
  }
  if (verb === 'message_subagent') {
    const conversationMessage = value.conversationMessage;
    return {
      control: 'message_subagent',
      ...(typeof value.receiptId === 'string' ? { receiptId: value.receiptId } : {}),
      ...(typeof value.executionStatus === 'string' ? { executionStatus: value.executionStatus as SubagentDeliveryReceipt['executionStatus'] } : {}),
      ...(conversationMessage && typeof conversationMessage === 'object' ? { conversationMessage: conversationMessage as ConversationMessageProvenance } : {}),
    };
  }
  return undefined;
}
