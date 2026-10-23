import { createHash } from 'node:crypto';

function canonicalize(value: unknown, depth = 0): unknown {
  if (depth > 64) throw new Error('STABLE_DIGEST_DEPTH_EXCEEDED');
  if (Array.isArray(value)) return value.map((item) => canonicalize(item, depth + 1));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
        .map((key) => [key, canonicalize((value as Record<string, unknown>)[key], depth + 1)]),
    );
  }
  return value;
}

/** Deterministic sha256 over key-sorted JSON; `undefined` properties are ignored. */
export function stableDigest(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(value)) ?? 'null')
    .digest('hex');
}
