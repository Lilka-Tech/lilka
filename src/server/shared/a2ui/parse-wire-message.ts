/**
 * Parses a single JSON line or object into an A2UI wire message shape.
 * Structural checks only; schema validation runs on the server and optionally on the client.
 */
export type A2uiWireMessage = Record<string, unknown> & { version?: string };

export type ParseWireResult = { ok: true; message: A2uiWireMessage } | { ok: false; error: string };

const TOP_LEVEL_KEYS = ['createSurface', 'updateComponents', 'updateDataModel', 'deleteSurface'] as const;

function isMessageListWrapper(value: unknown): value is { messages: unknown[] } {
  return Boolean(value && typeof value === 'object' && Array.isArray((value as { messages?: unknown }).messages));
}

export function expandWirePayload(parsed: unknown): A2uiWireMessage[] {
  if (Array.isArray(parsed)) {
    return parsed.filter((item): item is A2uiWireMessage => Boolean(item && typeof item === 'object'));
  }
  if (isMessageListWrapper(parsed)) {
    return parsed.messages.filter((item): item is A2uiWireMessage => Boolean(item && typeof item === 'object'));
  }
  if (parsed && typeof parsed === 'object') return [parsed as A2uiWireMessage];
  return [];
}

export function looksLikeA2uiMessage(value: unknown): value is A2uiWireMessage {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  if (typeof record.version === 'string' && TOP_LEVEL_KEYS.some((key) => key in record)) return true;
  return TOP_LEVEL_KEYS.some((key) => key in record);
}

export function parseA2uiJsonLine(line: string): ParseWireResult {
  const trimmed = line.trim();
  if (!trimmed) return { ok: false, error: 'empty_line' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'invalid_json' };
  }
  const messages = expandWirePayload(parsed);
  if (messages.length === 0) return { ok: false, error: 'not_a2ui_payload' };
  if (messages.length > 1) return { ok: false, error: 'multiple_messages_per_line' };
  const message = messages[0];
  if (!looksLikeA2uiMessage(message)) return { ok: false, error: 'not_a2ui_message' };
  return { ok: true, message };
}
