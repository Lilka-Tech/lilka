export function traceSourceReference(part: unknown, fallbackIndex: number): string {
  if (!part || typeof part !== 'object') return `stream:unknown:${fallbackIndex}`;
  const value = part as Record<string, unknown>;
  const type = typeof value.type === 'string' ? value.type : 'unknown';
  const stableId =
    typeof value.toolCallId === 'string'
      ? value.toolCallId
      : typeof value.activityId === 'string'
        ? value.activityId
        : typeof value.id === 'string'
          ? value.id
          : typeof value.from === 'string' && typeof value.to === 'string'
            ? `${value.from}:${value.to}`
            : String(fallbackIndex);
  return `stream:${type}:${stableId}`;
}
