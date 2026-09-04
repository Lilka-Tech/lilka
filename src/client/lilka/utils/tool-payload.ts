export function hasMeaningfulToolPayload(value: string): boolean {
  const normalized = value.trim();
  return normalized !== '' && normalized !== '{}' && normalized !== 'null' && normalized !== 'undefined';
}

export function serializeToolPayload(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** Prefer the richest non-empty tool input when ACP sends title-only updates after enriched args. */
export function mergeToolCallInput(current: string, incoming: unknown): string {
  const next = serializeToolPayload(incoming ?? '');
  if (!hasMeaningfulToolPayload(next)) return current;
  if (!hasMeaningfulToolPayload(current)) return next;
  return next.length >= current.length ? next : current;
}
