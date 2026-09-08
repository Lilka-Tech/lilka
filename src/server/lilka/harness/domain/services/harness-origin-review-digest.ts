import { createHash } from 'node:crypto';

export function canonicalHarnessValue(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalHarnessValue).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalHarnessValue(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

export function harnessOriginReviewDigest(root: string, manifest: unknown): string {
  return createHash('sha256').update(canonicalHarnessValue({ root, manifest })).digest('hex');
}
