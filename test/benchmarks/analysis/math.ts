export function round(value: number, digits = 6): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function safeRatio(numerator: number, denominator: number, digits = 6): number {
  return denominator > 0 ? round(numerator / denominator, digits) : 0;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((acc, item) => acc + item, 0) / values.length;
}

export function optionalMedian(values: readonly number[]): number | null {
  return values.length > 0 ? round(median(values), 2) : null;
}

export function groupByKey<T, K>(items: readonly T[], getKey: (item: T) => K): Map<K, T[]> {
  const map = new Map<K, T[]>();
  for (const item of items) {
    const key = getKey(item);
    const bucket = map.get(key) ?? [];
    bucket.push(item);
    map.set(key, bucket);
  }
  return map;
}

export function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export function formatOptionalPct(value: number | null): string {
  return value !== null ? pct(value) : 'N/A';
}

export function usd(value: number): string {
  return `$${value.toFixed(4)}`;
}

export function formatOptionalUsd(value: number | null): string {
  return value !== null ? usd(value) : 'N/A';
}

export function formatOptionalInt(value: number | null): string {
  return value !== null ? String(Math.round(value)) : 'N/A';
}

export function formatOptionalRatio(value: number | null, suffix = 'x'): string {
  return value !== null ? `${value.toFixed(2)}${suffix}` : 'N/A';
}

export function signedPp(delta: number): string {
  const sign = delta >= 0 ? '+' : '';
  return `${sign}${(delta * 100).toFixed(1)} pp`;
}
