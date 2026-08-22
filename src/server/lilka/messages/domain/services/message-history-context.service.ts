import type { MessageEntity } from '../entities/message.entity';

type StreamRecord = Record<string, unknown>;

export function formatAssistantHistoryContent(message: MessageEntity): string {
  const reasoning = extractReasoningText(message.streamParts).trim();
  const output = extractOutputText(message).trim();

  if (!reasoning) return output;
  if (!output) return ['[thinking anterior]', reasoning].join('\n');

  return ['[thinking anterior]', reasoning, '[resposta anterior]', output].join('\n\n');
}

export function formatMessageForHistoryBudget(message: MessageEntity): string {
  const assistantContent = message.output ? formatAssistantHistoryContent(message) : '';
  return [
    message.role,
    message.input,
    assistantContent,
    !assistantContent && typeof message.content === 'string' ? message.content : '',
    !assistantContent && Array.isArray(message.content) ? JSON.stringify(message.content) : '',
    message.providerOptions ? JSON.stringify(message.providerOptions) : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function extractOutputText(message: MessageEntity): string {
  if (typeof message.output === 'string') return message.output;
  if (typeof message.content === 'string') return message.content;
  return '';
}

function extractReasoningText(streamParts: MessageEntity['streamParts']): string {
  if (!Array.isArray(streamParts)) return '';

  let text = '';
  for (const raw of streamParts) {
    if (!raw || typeof raw !== 'object') continue;
    const part = raw as StreamRecord;
    if (part.type !== 'reasoning-delta' && part.type !== 'reasoning') continue;
    const delta = textValue(part.text) ?? textValue(part.textDelta) ?? textValue(part.delta);
    if (delta) text += delta;
  }

  return text;
}

function textValue(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}
