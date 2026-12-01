/** Text-only approximation, shared with the UI for older saved responses. */
export function estimateGeneratedTokens(text: string): number | undefined {
  return text.length ? Math.ceil(text.length / 4) : undefined;
}

export function metricNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

export function durationToMilliseconds(duration?: string): number | undefined {
  const match = duration?.trim().match(/^(\d+(?:\.\d+)?)\s*(ms|s|m)$/);
  if (!match) return undefined;
  return Number(match[1]) * (match[2] === 'ms' ? 1 : match[2] === 'm' ? 60_000 : 1000);
}
