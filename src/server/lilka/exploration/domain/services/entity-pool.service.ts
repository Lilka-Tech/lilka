import { EXPLORATION_ENTITY_KINDS, type ExplorationEntityKind, type ExplorationHints } from '@/server/shared/types/decision-exploration';
import type { ExplorationOptionItem } from '../contracts/exploration-pack.contract';

const SENSITIVE_KEY_PATTERN = /(token|secret|authorization|cookie|password|api[-_]?key|private[-_]?key|credential|bearer)/i;
const SENSITIVE_FILE_PATTERN = /(?:^|\/)(?:\.env(?:\.(?!example$|sample$|template$)[^/]+)?|\.local-secret-cache-key|\.oauth-key|id_rsa|id_ed25519)$/i;

const PATH_REGEX = /\b(?:src|test|tests|lib|app|apps|packages|services|cmd|pkg|internal|scripts|config|docs)\/[A-Za-z0-9_./-]+\.[A-Za-z0-9]{1,10}\b/g;
const STACK_FRAME_REGEX = /(?:at\s+(?:[A-Za-z0-9_$.<>]+\s+\()?|\b)([A-Za-z0-9_./-]+\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|rb|cs)):(\d+)(?::\d+)?/g;
const ENDPOINT_REGEX =
  /\b(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)?\s*(\/(?:api|v\d+|graphql|health|auth|webhooks?|users?|orders?|payments?|checkout|internal|admin)[A-Za-z0-9_./:-]{1,120})/g;
const ERROR_CLASS_REGEX = /\b([A-Z][A-Za-z0-9]{2,48}(?:Error|Exception|Fault|Failure|Timeout))\b/g;
const TRACE_ID_REGEX = /\b(?:trace[_-]?id|dd\.trace_id|correlation[_-]?id)["'=:\s]+([A-Za-z0-9_-]{8,64})\b/gi;
const SPAN_ID_REGEX = /\b(?:span[_-]?id|dd\.span_id)["'=:\s]+([A-Za-z0-9_-]{6,64})\b/gi;
const IDENTIFIER_REGEX = /\b([A-Z][a-z]+[A-Z][A-Za-z0-9]{1,60}|[a-z][a-z0-9]+_[a-z][a-z0-9_]{2,60})\b/g;

const STRUCTURED_FIELD_TO_KIND: Record<string, ExplorationEntityKind> = {
  trace_id: 'trace_id',
  traceid: 'trace_id',
  'dd.trace_id': 'trace_id',
  span_id: 'span_id',
  spanid: 'span_id',
  'dd.span_id': 'span_id',
  service: 'service',
  service_name: 'service',
  servicename: 'service',
  env: 'env',
  environment: 'env',
  host: 'host',
  hostname: 'host',
  resource: 'endpoint',
  resource_name: 'endpoint',
  'http.url': 'endpoint',
  endpoint: 'endpoint',
  'error.kind': 'error',
  'error.type': 'error',
  error_type: 'error',
  exception: 'error',
  monitor: 'monitor',
  monitor_name: 'monitor',
  metric: 'metric',
  metric_name: 'metric',
  commit: 'commit',
  sha: 'commit',
};

const SIMPLE_TEXT_PATTERNS: ReadonlyArray<{ kind: ExplorationEntityKind; regex: RegExp; group: number }> = [
  { kind: 'path', regex: PATH_REGEX, group: 0 },
  { kind: 'endpoint', regex: ENDPOINT_REGEX, group: 1 },
  { kind: 'error', regex: ERROR_CLASS_REGEX, group: 1 },
  { kind: 'trace_id', regex: TRACE_ID_REGEX, group: 1 },
  { kind: 'span_id', regex: SPAN_ID_REGEX, group: 1 },
];

export interface EntityPoolEntry {
  readonly kind: ExplorationEntityKind;
  readonly value: string;
  readonly label: string;
  readonly pinned: boolean;
  firstSeenStep: number;
  lastSeenStep: number;
  hits: number;
}

export function isSecretLikePath(candidate: string): boolean {
  const normalized = candidate.replaceAll('\\', '/').trim();
  return SENSITIVE_FILE_PATTERN.test(normalized);
}

export function redactSensitiveValue(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[truncated]';
  if (typeof value === 'string') {
    return value
      .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[REDACTED]')
      .replace(/((?:api[_-]?key|token|secret|password)\s*[=:]\s*["']?)[^\s"',;]{6,}/gi, '$1[REDACTED]');
  }
  if (Array.isArray(value)) return value.slice(0, 200).map((item) => redactSensitiveValue(item, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEY_PATTERN.test(key) ? '[REDACTED]' : redactSensitiveValue(entry, depth + 1);
    }
    return out;
  }
  return value;
}

function finalizeHarvestMap(harvested: Partial<Record<ExplorationEntityKind, Set<string>>>): Partial<Record<ExplorationEntityKind, string[]>> {
  const out: Partial<Record<ExplorationEntityKind, string[]>> = {};
  for (const [kind, set] of Object.entries(harvested) as Array<[ExplorationEntityKind, Set<string>]>) {
    if (set.size > 0) out[kind] = [...set];
  }
  return out;
}

function mergeHarvestSets(
  target: Partial<Record<ExplorationEntityKind, Set<string>>>,
  source: Partial<Record<ExplorationEntityKind, readonly string[]>>,
): void {
  for (const [k, vals] of Object.entries(source) as Array<[ExplorationEntityKind, readonly string[] | undefined]>) {
    if (!vals?.length) continue;
    const set = target[k] ?? new Set<string>();
    for (const v of vals) set.add(v);
    target[k] = set;
  }
}

/**
 * Grounded, typed Entity Pool accumulated across exploration steps.
 */
export class EntityPool {
  private readonly buckets = new Map<ExplorationEntityKind, Map<string, EntityPoolEntry>>();
  private mutationVersion = 0;

  constructor() {
    for (const kind of EXPLORATION_ENTITY_KINDS) {
      this.buckets.set(kind, new Map());
    }
  }

  get version(): number {
    return this.mutationVersion;
  }

  private registerParentDir(pathValue: string, step: number, pinned?: boolean): void {
    const normalized = pathValue.replaceAll('\\', '/');
    const slash = normalized.lastIndexOf('/');
    if (slash > 0) this.add('dir', normalized.slice(0, slash), { step, pinned });
  }

  private isRejectedValue(kind: ExplorationEntityKind, value: string): boolean {
    if (!value || value.length > 512) return true;
    return (kind === 'path' || kind === 'dir') && isSecretLikePath(value);
  }

  private buildPoolEntry(kind: ExplorationEntityKind, value: string, step: number, options?: { label?: string; pinned?: boolean }): EntityPoolEntry {
    return {
      kind,
      value,
      label: options?.label?.trim() || value,
      pinned: options?.pinned === true,
      firstSeenStep: step,
      lastSeenStep: step,
      hits: 1,
    };
  }

  add(kind: ExplorationEntityKind, rawValue: string, options?: { label?: string; step?: number; pinned?: boolean }): boolean {
    const value = rawValue.trim();
    const bucket = this.buckets.get(kind);
    if (!bucket || this.isRejectedValue(kind, value)) return false;

    const step = options?.step ?? 0;
    const existing = bucket.get(value);
    if (existing) {
      existing.hits += 1;
      existing.lastSeenStep = Math.max(existing.lastSeenStep, step);
      return false;
    }

    bucket.set(value, this.buildPoolEntry(kind, value, step, options));
    this.mutationVersion += 1;
    if (kind === 'path') this.registerParentDir(value, step, options?.pinned);
    return true;
  }

  addMany(entities: Partial<Record<ExplorationEntityKind, readonly string[]>>, step: number, pinned = false): number {
    let added = 0;
    for (const [kind, values] of Object.entries(entities) as Array<[ExplorationEntityKind, readonly string[] | undefined]>) {
      if (!values) continue;
      for (const value of values) {
        if (this.add(kind, value, { step, pinned })) added += 1;
      }
    }
    return added;
  }

  ingestHints(hints?: ExplorationHints): number {
    if (!hints) return 0;
    return this.addMany(
      {
        path: hints.paths,
        dir: hints.dirs,
        symbol: hints.symbols,
        service: hints.services,
        env: hints.envs,
        term: hints.terms,
        trace_id: hints.traceIds,
        endpoint: hints.endpoints,
      },
      0,
      true,
    );
  }

  private collectToken(
    harvested: Partial<Record<ExplorationEntityKind, Set<string>>>,
    kind: ExplorationEntityKind,
    value: string,
    step: number,
    pinned: boolean,
  ): void {
    const cleaned = value.trim().replace(/^['"`(]+|['"`),.;:]+$/g, '');
    if (!cleaned || cleaned.length > 256) return;
    if (this.add(kind, cleaned, { step, pinned })) {
      const set = harvested[kind] ?? new Set<string>();
      set.add(cleaned);
      harvested[kind] = set;
    }
  }

  private harvestStackFrames(text: string, harvested: Partial<Record<ExplorationEntityKind, Set<string>>>, step: number, pinned: boolean): void {
    for (const match of text.matchAll(STACK_FRAME_REGEX)) {
      const file = match[1];
      if (!file || file.startsWith('node:') || file.includes('node_modules/')) continue;
      this.collectToken(harvested, 'path', file.replace(/^\.\//, ''), step, pinned);
    }
  }

  private harvestIdentifiers(text: string, harvested: Partial<Record<ExplorationEntityKind, Set<string>>>, step: number, pinned: boolean): void {
    let identifierCount = 0;
    for (const match of text.matchAll(IDENTIFIER_REGEX)) {
      if (identifierCount >= 24) break;
      const candidate = match[1];
      if (!candidate || candidate.endsWith('Error') || candidate.endsWith('Exception')) continue;
      this.collectToken(harvested, 'symbol', candidate, step, pinned);
      identifierCount += 1;
    }
  }

  private harvestStackAndIdentifiers(text: string, harvested: Partial<Record<ExplorationEntityKind, Set<string>>>, step: number, pinned: boolean): void {
    this.harvestStackFrames(text, harvested, step, pinned);
    this.harvestIdentifiers(text, harvested, step, pinned);
  }

  /** Deterministically extracts grounded tokens from free text (objective, logs, stack traces, code). */
  harvestFromText(text: string, step: number, pinned = false): Partial<Record<ExplorationEntityKind, string[]>> {
    if (!text) return {};
    const harvested: Partial<Record<ExplorationEntityKind, Set<string>>> = {};
    for (const rule of SIMPLE_TEXT_PATTERNS) {
      for (const match of text.matchAll(rule.regex)) {
        if (match[rule.group]) this.collectToken(harvested, rule.kind, match[rule.group], step, pinned);
      }
    }
    this.harvestStackAndIdentifiers(text, harvested, step, pinned);
    return finalizeHarvestMap(harvested);
  }

  private visitStructuredObject(
    record: Record<string, unknown>,
    depth: number,
    step: number,
    harvested: Partial<Record<ExplorationEntityKind, Set<string>>>,
  ): void {
    for (const [key, val] of Object.entries(record)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) continue;
      const mappedKind = STRUCTURED_FIELD_TO_KIND[key.toLowerCase()];
      if (mappedKind && typeof val === 'string' && val.trim()) {
        this.collectToken(harvested, mappedKind, val, step, false);
      } else {
        this.visitStructuredNode(val, depth + 1, step, harvested);
      }
    }
  }

  private visitStructuredString(value: string, step: number, harvested: Partial<Record<ExplorationEntityKind, Set<string>>>): void {
    if (value.length >= 6 && value.length <= 2_000) {
      mergeHarvestSets(harvested, this.harvestFromText(value, step));
    }
  }

  private visitStructuredNode(node: unknown, depth: number, step: number, harvested: Partial<Record<ExplorationEntityKind, Set<string>>>): void {
    if (depth > 6 || node == null) return;
    if (typeof node === 'string') {
      this.visitStructuredString(node, step, harvested);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node.slice(0, 60)) this.visitStructuredNode(item, depth + 1, step, harvested);
      return;
    }
    if (typeof node === 'object') this.visitStructuredObject(node as Record<string, unknown>, depth, step, harvested);
  }

  /** Deterministically extracts structured fields from JSON observations (e.g., Datadog/MCP payloads). */
  harvestFromStructured(payload: unknown, step: number): Partial<Record<ExplorationEntityKind, string[]>> {
    const harvested: Partial<Record<ExplorationEntityKind, Set<string>>> = {};
    this.visitStructuredNode(payload, 0, step, harvested);
    return finalizeHarvestMap(harvested);
  }

  list(kinds: readonly ExplorationEntityKind[], maxItems = 500): ExplorationOptionItem[] {
    const entries: EntityPoolEntry[] = [];
    for (const kind of kinds) {
      const bucket = this.buckets.get(kind);
      if (bucket) entries.push(...bucket.values());
    }
    entries.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.lastSeenStep !== b.lastSeenStep) return b.lastSeenStep - a.lastSeenStep;
      if (a.hits !== b.hits) return b.hits - a.hits;
      return a.value.localeCompare(b.value);
    });
    const seen = new Set<string>();
    const options: ExplorationOptionItem[] = [];
    for (const entry of entries) {
      if (seen.has(entry.value)) continue;
      seen.add(entry.value);
      options.push({
        key: `${entry.kind}:${entry.value}`,
        label: kinds.length > 1 ? `[${entry.kind}] ${entry.label}` : entry.label,
        value: entry.value,
        pinned: entry.pinned,
      });
      if (options.length >= maxItems) break;
    }
    return options;
  }

  stats(): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const [kind, bucket] of this.buckets.entries()) {
      if (bucket.size > 0) counts[kind] = bucket.size;
    }
    return counts;
  }

  summary(maxPerKind = 25): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const kind of EXPLORATION_ENTITY_KINDS) {
      const items = this.list([kind], maxPerKind);
      if (items.length > 0) out[kind] = items.map((item) => String(item.value));
    }
    return out;
  }
}
