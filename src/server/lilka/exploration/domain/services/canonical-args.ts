export interface CanonicalizeArgsOptions {
  /** Deterministic key ordering expected by the downstream tool or MCP runner. */
  readonly orderedKeys?: readonly string[];
  /** Cosmetic keys excluded from `semanticKey` deduplication (e.g. `limit`, `maxEntries`). */
  readonly ignoreForSemanticKey?: readonly string[];
  /** String values treated as omitted no-op filters (e.g. `['all', '']`). */
  readonly omitStringValues?: readonly string[];
  /** Optional schema property map for deterministic numeric/boolean coercion. */
  readonly schemaProperties?: Record<string, Record<string, unknown>>;
  /** Optional custom value normalizer per key (e.g. path normalization or sorted query clauses). */
  readonly normalizeValues?: Record<string, (value: unknown) => unknown>;
}

export interface CanonicalizedArgsResult {
  readonly args: Record<string, unknown>;
  readonly semanticKey: string;
}

function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableSerialize(item)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, val]) => val !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableSerialize(v)}`).join(',')}}`;
}

function coerceNumericValue(value: unknown, schema: Record<string, unknown>): unknown {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
  if (!Number.isFinite(parsed)) return value;
  let clamped = schema.type === 'integer' ? Math.trunc(parsed) : parsed;
  if (typeof schema.minimum === 'number') clamped = Math.max(schema.minimum, clamped);
  if (typeof schema.maximum === 'number') clamped = Math.min(schema.maximum, clamped);
  return clamped;
}

function coerceBooleanValue(value: unknown): unknown {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

function coerceBySchema(value: unknown, schema?: Record<string, unknown>): unknown {
  if (!schema || value === undefined || value === null) return value;
  if (schema.type === 'integer' || schema.type === 'number') return coerceNumericValue(value, schema);
  if (schema.type === 'boolean') return coerceBooleanValue(value);
  if (schema.type === 'string' && typeof value !== 'string') return String(value);
  return value;
}

function normalizeEntryMap(rawArgs: Record<string, unknown>, options: CanonicalizeArgsOptions): Map<string, unknown> {
  const omitStrings = new Set((options.omitStringValues ?? ['']).map((entry) => entry.toLowerCase()));
  const schemaProps = options.schemaProperties ?? {};
  const normalizers = options.normalizeValues ?? {};
  const normalizedMap = new Map<string, unknown>();

  for (const [key, rawValue] of Object.entries(rawArgs)) {
    if (rawValue === undefined) continue;
    const stepped = normalizers[key] ? normalizers[key](rawValue) : rawValue;
    const coerced = coerceBySchema(stepped, schemaProps[key]);
    if (typeof coerced === 'string') {
      const trimmed = coerced.trim();
      if (omitStrings.has(trimmed.toLowerCase())) continue;
      normalizedMap.set(key, trimmed);
    } else {
      normalizedMap.set(key, coerced);
    }
  }
  return normalizedMap;
}

function orderEntryMap(normalizedMap: ReadonlyMap<string, unknown>, orderedKeys?: readonly string[]): Record<string, unknown> {
  const ordered: Record<string, unknown> = {};
  const allKeys = [...(orderedKeys ?? []), ...[...normalizedMap.keys()].sort((a, b) => a.localeCompare(b))];
  for (const key of allKeys) {
    if (normalizedMap.has(key) && !(key in ordered)) {
      ordered[key] = normalizedMap.get(key);
    }
  }
  return ordered;
}

/**
 * Normalizes, coerces, and canonically orders arguments before passing them to a local
 * exploration tool or MCP runner, and builds a stable semantic deduplication key.
 */
export function canonicalizeExplorationArgs(rawArgs: Record<string, unknown>, options: CanonicalizeArgsOptions = {}): CanonicalizedArgsResult {
  const normalizedMap = normalizeEntryMap(rawArgs, options);
  const ordered = orderEntryMap(normalizedMap, options.orderedKeys);
  const ignoreSemantic = new Set(options.ignoreForSemanticKey ?? []);
  const semanticPayload = Object.fromEntries(Object.entries(ordered).filter(([key]) => !ignoreSemantic.has(key)));
  return { args: ordered, semanticKey: stableSerialize(semanticPayload) };
}

/** Normalizes relative workspace paths consistently across exploration tools. */
export function normalizeRelativePathArg(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const cleaned = value.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
  return cleaned || '.';
}

/** Canonicalizes whitespace-separated facet query strings (e.g. Datadog) by sorting clauses. */
export function normalizeFacetQueryString(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed || trimmed === '*') return '*';
  const tokens = trimmed.match(/"[^"]*"|\S+/g);
  if (!tokens || tokens.length <= 1) return trimmed;
  return [...new Set(tokens)].sort((a, b) => a.localeCompare(b)).join(' ');
}
