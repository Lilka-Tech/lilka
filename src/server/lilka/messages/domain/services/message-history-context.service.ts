import type { MessageEntity } from '../entities/message.entity';

export function formatAssistantHistoryContent(message: MessageEntity): string {
  return extractOutputText(message).trim();
}

export function formatAssistantHistoryReasoning(message: MessageEntity): string {
  if (!Array.isArray(message.streamParts)) return '';
  return message.streamParts
    .flatMap((part) => {
      if (!part || typeof part !== 'object' || (part.type !== 'reasoning-delta' && part.type !== 'reasoning')) return [];
      const value = part as Record<string, unknown>;
      const text = value.text ?? value.textDelta ?? value.delta;
      return typeof text === 'string' ? [text] : [];
    })
    .join('')
    .trim();
}

export function formatMessageForHistoryBudget(message: MessageEntity): string {
  const assistantContent = message.output ? formatAssistantHistoryContent(message) : '';
  const assistantReasoning = message.output ? formatAssistantHistoryReasoning(message) : '';
  const toolParts = formatAssistantToolHistoryForBudget(message);
  return [
    message.role,
    message.input,
    assistantReasoning,
    assistantContent,
    toolParts,
    !assistantContent && typeof message.content === 'string' ? message.content : '',
    !assistantContent && Array.isArray(message.content) ? JSON.stringify(message.content) : '',
    message.providerOptions ? JSON.stringify(message.providerOptions) : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function formatAssistantToolHistoryForBudget(message: MessageEntity): string {
  if (!Array.isArray(message.streamParts) || message.streamParts.length === 0) return '';
  const pieces: string[] = [];
  for (const part of message.streamParts) {
    if (!part || typeof part !== 'object') continue;
    if (part.type === 'tool-call' || part.type === 'tool-result' || part.type === 'tool-error') {
      try {
        pieces.push(JSON.stringify(part));
      } catch {
        // Ignore unserializable diagnostic fields.
      }
    }
  }
  return pieces.join('\n');
}

function extractOutputText(message: MessageEntity): string {
  if (typeof message.output === 'string') return message.output;
  if (typeof message.content === 'string') return message.content;
  return '';
}
