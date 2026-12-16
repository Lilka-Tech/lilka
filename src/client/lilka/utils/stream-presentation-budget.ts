import { deferStreamUiPresentation, type StreamUiState } from './stream-event-state';

/**
 * Non-rendered control/metadata stream events that never accumulate in the live
 * preview transcript and must never count toward the preview display budget.
 */
export const NON_RENDERED_STREAM_EVENT_TYPES = new Set([
  'acp-commands',
  'conversation-created',
  'acp-user-prompt',
  'acp-user-prompt-resolved',
  'generation-progress',
  'provider-fallback',
  'context-compacted',
  'context-usage',
  'finish-step',
  'finish',
  'error',
  'generation-interrupted',
  'stream-resync-required',
]);

/** Transport envelope keys that carry wire metadata rather than rendered content. */
const TRANSPORT_ENVELOPE_KEYS = new Set(['journalSource', 'occurredAt', 'eventIndex', 'runId', 'conversationId', 'messageId']);

const NARRATIVE_DELTA_TYPES = new Set(['text-delta', 'text', 'reasoning-delta', 'reasoning']);

export function isNonRenderedStreamEventType(type: unknown): boolean {
  return typeof type === 'string' && NON_RENDERED_STREAM_EVENT_TYPES.has(type);
}

/** Upper bound on UTF-8 logical payload, without allocating another serialized payload. */
export function logicalPayloadUpperBytes(value: unknown, ceiling = Infinity, ancestors = new Set<object>()): number {
  if (typeof value === 'string') return Math.min(ceiling, value.length * 3 + 2);
  if (typeof value === 'number' || typeof value === 'boolean') return 32;
  if (!value || typeof value !== 'object') return 4;
  if (ancestors.has(value)) return 0;
  ancestors.add(value);
  let bytes = 2;
  const entries = value instanceof Map ? [...value.entries()] : Object.entries(value);
  for (const [key, child] of entries) {
    bytes += String(key).length * 3 + 4 + logicalPayloadUpperBytes(child, ceiling - bytes, ancestors);
    if (bytes >= ceiling) break;
  }
  ancestors.delete(value);
  return Math.min(ceiling, bytes);
}

function renderedEventUpperBytes(event: unknown, ceiling: number): number {
  if (!event || typeof event !== 'object') return logicalPayloadUpperBytes(event, ceiling);
  const record = event as Record<string, unknown>;
  if (isNonRenderedStreamEventType(record.type)) return 0;
  if (typeof record.type === 'string' && NARRATIVE_DELTA_TYPES.has(record.type)) {
    const content = record.text ?? record.textDelta ?? record.delta;
    if (typeof content === 'string') return logicalPayloadUpperBytes(content, ceiling);
  }
  const stripped: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(record)) {
    if (TRANSPORT_ENVELOPE_KEYS.has(key)) continue;
    stripped[key] = child;
  }
  return logicalPayloadUpperBytes(stripped, ceiling);
}

const credits = new WeakMap<StreamUiState, number>();
// Ceiling on rendered live preview content (excluding wire envelopes and non-rendered
// control/metadata events) before deferring live rendering to durable details.
export const LIVE_EVENT_CREDIT_LIMIT = 512 * 1024;
export function admitStreamPresentationEvent(state: StreamUiState, event: unknown, notice: string): boolean {
  if (event && typeof event === 'object' && isNonRenderedStreamEventType((event as { type?: unknown }).type)) {
    return !state.presentationDeferred;
  }
  if (state.presentationDeferred) return false;
  const cost = renderedEventUpperBytes(event, LIVE_EVENT_CREDIT_LIMIT + 1);
  if (cost <= 0) return true;
  const next = (credits.get(state) ?? 0) + cost;
  credits.set(state, next);
  if (next <= LIVE_EVENT_CREDIT_LIMIT) return true;
  deferStreamUiPresentation(state, notice);
  return false;
}

export function resetStreamPresentationBudget(state: StreamUiState): void {
  credits.delete(state);
}
