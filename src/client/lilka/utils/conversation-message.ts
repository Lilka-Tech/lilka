export interface ConversationMessage {
  sourceConversationId: string;
  sourceConversationTitle: string;
  targetConversationId: string;
  targetConversationTitle: string;
  message: string;
}

export interface SubagentDeliveryReceipt {
  receiptId: string;
  sourceMessageId: string;
  messageId: string;
  deliveryStatus: 'received';
  executionStatus: 'processing' | 'completed' | 'failed' | 'cancelled';
  text: string;
  error?: string;
}

export interface SentConversationMessage extends ConversationMessage {
  deliveryReceipt?: SubagentDeliveryReceipt;
}

function readDurableReceipt(result: Record<string, unknown>): SubagentDeliveryReceipt | null {
  if (result.durableReceipt !== true || result.deliveryStatus !== 'received') return null;
  if (!['processing', 'completed', 'failed', 'cancelled'].includes(String(result.executionStatus))) return null;
  if (['receiptId', 'sourceMessageId', 'messageId'].some((key) => typeof result[key] !== 'string' || !String(result[key]).trim())) return null;
  return {
    receiptId: result.receiptId as string,
    sourceMessageId: result.sourceMessageId as string,
    messageId: result.messageId as string,
    deliveryStatus: 'received',
    executionStatus: result.executionStatus as SubagentDeliveryReceipt['executionStatus'],
    text: typeof result.text === 'string' ? result.text : '',
    ...(typeof result.error === 'string' ? { error: result.error } : {}),
  };
}

export function parseConversationMessage(value: unknown): ConversationMessage | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (
    ['sourceConversationId', 'sourceConversationTitle', 'targetConversationId', 'targetConversationTitle', 'message'].some(
      (key) => typeof record[key] !== 'string',
    )
  )
    return null;
  return record as unknown as ConversationMessage;
}

const MESSAGE_TOOLS = new Set(['send_message_to_conversation', 'message_subagent', 'spawn_subagent', 'spawn_subagent_team']);
type MessageTool = { name: string; input?: string; out?: string; status?: string };

/** Compatibility for callers that only need the first delivery. */
export function sentConversationMessage(tool: MessageTool): ConversationMessage | null {
  return sentConversationMessages(tool)[0] ?? null;
}

export function sentConversationMessages(tool: MessageTool): SentConversationMessage[] {
  if (tool.status === 'denied') return [];
  const name = effectiveMessageTool(tool);
  if (!name) return [];
  const spawn = name === 'spawn_subagent' || name === 'spawn_subagent_team';
  const messages = readConversationMessageResults(tool.out, spawn, tool.status === 'error' || tool.status === 'running', spawn && tool.status === 'error');
  const unique = new Map<string, SentConversationMessage>();
  for (const message of messages) unique.set(conversationMessageIdentity(message), message);
  return [...unique.values()];
}

export function conversationMessageIdentity(message: ConversationMessage & { deliveryReceipt?: SubagentDeliveryReceipt }): string {
  if (message.deliveryReceipt) return `receipt:${message.deliveryReceipt.receiptId}`;
  return JSON.stringify([message.sourceConversationId, message.targetConversationId, message.message]);
}

const PROXY_MESSAGE_TOOL_NAMES = new Set([
  'call_tool',
  'execute_tool',
  'execute_tools',
  '@lilka-workspace/call_tool',
  '@lilka-workspace/execute_tool',
  '@lilka-workspace/execute_tools',
  'lilka-workspace/call_tool',
  'lilka-workspace/execute_tool',
  'lilka-workspace/execute_tools',
  'lilka-workspace: call_tool',
  'lilka-workspace: execute_tool',
  'lilka-workspace: execute_tools',
]);

const WRAPPED_PROXY_TOOL_NAMES = new Set(['call_tool', 'execute_tool', 'execute_tools']);

function effectiveMessageTool(tool: MessageTool): string | null {
  const directName = tool.name.split('/').pop() ?? tool.name;
  if (MESSAGE_TOOLS.has(directName)) return directName;
  if (!PROXY_MESSAGE_TOOL_NAMES.has(tool.name)) return null;
  try {
    let input = JSON.parse(tool.input ?? '') as Record<string, unknown>;
    if (!input || typeof input !== 'object') return null;
    if (input.providerIdentifier === 'lilka-workspace' && typeof input.toolName === 'string' && WRAPPED_PROXY_TOOL_NAMES.has(input.toolName)) {
      if (!input.args || typeof input.args !== 'object') return null;
      input = input.args as Record<string, unknown>;
    }
    return typeof input.name === 'string' && MESSAGE_TOOLS.has(input.name) ? input.name : null;
  } catch {
    return null;
  }
}

/** Only unwrap known provider/MCP envelopes, with fixed depth and work limits. */
function readConversationMessageResults(value: unknown, spawn: boolean, blockedTool: boolean, allowPartialMember: boolean): SentConversationMessage[] {
  let budget = 192;
  const read = (candidate: unknown, depth: number, member = false): SentConversationMessage[] => {
    if (depth > 10 || --budget < 0) return [];
    try {
      if (typeof candidate === 'string') return read(JSON.parse(candidate), depth + 1, member);
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return [];
      const result = candidate as Record<string, unknown>;
      const members = spawn ? ['results', 'subagents'].flatMap((key) => (Array.isArray(result[key]) ? (result[key] as unknown[]).slice(0, 32) : [])) : [];
      const direct =
        parseConversationMessage(result.conversationMessage) ??
        parseConversationMessage((result.extra as Record<string, unknown> | undefined)?.conversationMessage);
      const receipt = readDurableReceipt(result);
      const failed = result.isError === true || result.success === false || result.status === 'error' || Boolean(result.error);
      // Delivery is durable even if execution later fails. A regular tool result
      // points to the standalone source message and must not duplicate its card.
      const duplicate = typeof result.sourceMessageId === 'string' && result.durableReceipt !== true;
      const malformedReceipt = result.durableReceipt === true && !receipt;
      const messages: SentConversationMessage[] =
        direct && !duplicate && !malformedReceipt && (receipt || (!failed && (!blockedTool || (member && allowPartialMember))))
          ? [{ ...direct, ...(receipt ? { deliveryReceipt: receipt } : {}) }]
          : [];
      if (failed && !receipt) return members.flatMap((item) => read(item, depth + 1, true));
      messages.push(...members.flatMap((item) => read(item, depth + 1, true)));
      if (result.Json !== undefined) messages.push(...read(result.Json, depth + 1, member));
      for (const item of (Array.isArray(result.items) ? result.items : []).slice(0, 32)) messages.push(...read(item, depth + 1, member));
      for (const part of (Array.isArray(result.content) ? result.content : []).slice(0, 32)) {
        if (!part || typeof part !== 'object' || part.type !== 'text') continue;
        messages.push(...read(part.text, depth + 1, member));
      }
      return messages;
    } catch {
      return [];
    }
  };
  return read(value, 0);
}
