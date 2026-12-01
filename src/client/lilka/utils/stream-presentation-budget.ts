import { deferStreamUiPresentation, type StreamUiState } from './stream-event-state';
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
const credits = new WeakMap<StreamUiState, number>();
// Every retained event can occur as transcript, parsed state, parser segments,
// tool maps and a previous/current React snapshot. Reserve 32x input bound.
export const LIVE_EVENT_CREDIT_LIMIT = 64 * 1024;
export function admitStreamPresentationEvent(state: StreamUiState, event: unknown, notice: string): boolean {
  if (state.presentationDeferred) return false;
  const next = (credits.get(state) ?? 0) + logicalPayloadUpperBytes(event, LIVE_EVENT_CREDIT_LIMIT + 1);
  credits.set(state, next);
  if (next <= LIVE_EVENT_CREDIT_LIMIT) return true;
  deferStreamUiPresentation(state, notice);
  return false;
}

export function resetStreamPresentationBudget(state: StreamUiState): void {
  credits.delete(state);
}
