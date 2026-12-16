import type { ExplorationCitation, ExplorationEntityKind } from '@/server/shared/types/decision-exploration';
import type { ExplorationOptionItem, ExplorationParameterSpec, ExplorationToolRole } from '../contracts/exploration-pack.contract';
import type { McpFacetToolDescriptor } from '../contracts/mcp-facet-source.contract';
import { canonicalizeExplorationArgs, normalizeFacetQueryString } from '../services/canonical-args';

export interface McpCatalogBinding {
  readonly catalogKey: string;
  readonly entityKind?: ExplorationEntityKind;
  readonly toolMatcher: RegExp;
  readonly defaultArgs?: Record<string, unknown>;
  readonly extractOptions: (raw: unknown) => ExplorationOptionItem[];
}

export interface McpToolFacetBinding {
  readonly id: string;
  readonly role: ExplorationToolRole;
  readonly toolMatcher: RegExp;
  readonly description: string;
  readonly parameters: readonly ExplorationParameterSpec[];
  readonly canonicalizeArgs?: (selectedArgs: Record<string, unknown>) => { readonly args: Record<string, unknown>; readonly semanticKey: string };
  readonly mapArgs: (selectedArgs: Record<string, unknown>, descriptor: McpFacetToolDescriptor) => Record<string, unknown>;
  readonly formatResult?: (
    raw: unknown,
    selectedArgs: Record<string, unknown>,
  ) => {
    readonly summary: string;
    readonly excerpt: string;
    readonly citations?: readonly ExplorationCitation[];
    readonly harvestedEntities?: Partial<Record<ExplorationEntityKind, readonly string[]>>;
  };
}

export interface McpFacetProfile {
  readonly id: string;
  readonly description: string;
  matchesDescriptor(descriptor: McpFacetToolDescriptor): boolean;
  readonly catalogBindings: readonly McpCatalogBinding[];
  readonly toolBindings: readonly McpToolFacetBinding[];
}

const TIMEFRAME_MS: Record<string, number> = {
  '15m': 15 * 60_000,
  '1h': 60 * 60_000,
  '6h': 6 * 60 * 60_000,
  '24h': 24 * 60 * 60_000,
  '7d': 7 * 24 * 60 * 60_000,
};

function timeframeRange(timeframe: unknown) {
  const key = typeof timeframe === 'string' && Object.hasOwn(TIMEFRAME_MS, timeframe) ? timeframe : '1h';
  const now = Date.now();
  const start = now - TIMEFRAME_MS[key];
  return {
    fromIso: new Date(start).toISOString(),
    toIso: new Date(now).toISOString(),
    fromSec: Math.floor(start / 1000),
    toSec: Math.floor(now / 1000),
  };
}

function schemaProps(descriptor: McpFacetToolDescriptor): Record<string, Record<string, unknown>> {
  const props = descriptor.parametersSchema?.properties;
  return props && typeof props === 'object' ? (props as Record<string, Record<string, unknown>>) : {};
}

function isNumericSchemaProp(prop?: Record<string, unknown>): boolean {
  return prop?.type === 'number' || prop?.type === 'integer';
}

function setSchemaTimeKey(target: Record<string, unknown>, props: Record<string, Record<string, unknown>>, key: string, sec: number, iso: string): void {
  if (key in props) target[key] = isNumericSchemaProp(props[key]) ? sec : iso;
}

function applyTimeRangeToSchema(target: Record<string, unknown>, props: Record<string, Record<string, unknown>>, timeframe: unknown): void {
  const range = timeframeRange(timeframe);
  setSchemaTimeKey(target, props, 'from', range.fromSec, range.fromIso);
  setSchemaTimeKey(target, props, 'start', range.fromSec, range.fromIso);
  setSchemaTimeKey(target, props, 'to', range.toSec, range.toIso);
  setSchemaTimeKey(target, props, 'end', range.toSec, range.toIso);
  if (typeof timeframe !== 'string') return;
  if ('timeframe' in props) target.timeframe = timeframe;
  if ('time_range' in props) target.time_range = timeframe;
}

function nonEmptyFacet(value: unknown, skipAll = false): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || (skipAll && trimmed === 'all')) return null;
  return trimmed;
}

const STRING_CLAUSE_SPECS: ReadonlyArray<{ key: string; skipAll: boolean; format: (val: string) => string }> = [
  { key: 'service', skipAll: false, format: (v) => `service:${v}` },
  { key: 'env', skipAll: true, format: (v) => `env:${v}` },
  { key: 'status', skipAll: true, format: (v) => `status:${v}` },
  { key: 'traceId', skipAll: false, format: (v) => `trace_id:${v}` },
  { key: 'endpoint', skipAll: false, format: (v) => `resource_name:*${v}*` },
  {
    key: 'focus',
    skipAll: false,
    format: (v) => {
      const token = v.replaceAll('"', '');
      return token.includes(' ') ? `"${token}"` : token;
    },
  },
];

function buildDatadogQueryString(selectedArgs: Record<string, unknown>, includeDuration = false): string {
  const clauses: string[] = [];
  for (const spec of STRING_CLAUSE_SPECS) {
    const val = nonEmptyFacet(selectedArgs[spec.key], spec.skipAll);
    if (val) clauses.push(spec.format(val));
  }
  if (includeDuration && typeof selectedArgs.minDurationMs === 'number' && selectedArgs.minDurationMs > 0) {
    clauses.push(`@duration:>=${selectedArgs.minDurationMs}ms`);
  }
  return clauses.length > 0 ? [...new Set(clauses)].sort((a, b) => a.localeCompare(b)).join(' ') : '*';
}

function extractArrayItems(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== 'object') return [];
  const obj = raw as Record<string, unknown>;
  for (const key of ['data', 'items', 'logs', 'spans', 'traces', 'services', 'monitors', 'hosts', 'results', 'series']) {
    if (Array.isArray(obj[key])) return obj[key] as unknown[];
  }
  return [];
}

function firstStringCandidate(attrs: Record<string, unknown>, rec: Record<string, unknown>, fieldCandidates: readonly string[]): string | null {
  for (const key of fieldCandidates) {
    const raw = attrs[key] ?? rec[key];
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
  }
  return null;
}

function formatCatalogOptionLabel(val: string, attrs: Record<string, unknown>): string {
  const state = typeof attrs.overall_state === 'string' ? ` [${attrs.overall_state}]` : '';
  const env = typeof attrs.env === 'string' ? ` (env:${attrs.env})` : '';
  return `${val}${env}${state}`;
}

function extractOptionFromItem(item: unknown, fieldCandidates: readonly string[]): { value: string; label: string } | null {
  if (typeof item === 'string') {
    const val = item.trim();
    return val ? { value: val, label: val } : null;
  }
  if (!item || typeof item !== 'object') return null;
  const rec = item as Record<string, unknown>;
  const attrs = rec.attributes && typeof rec.attributes === 'object' ? (rec.attributes as Record<string, unknown>) : rec;
  const val = firstStringCandidate(attrs, rec, fieldCandidates);
  return val ? { value: val, label: formatCatalogOptionLabel(val, attrs) } : null;
}

function extractStringOptions(raw: unknown, fieldCandidates: readonly string[]): ExplorationOptionItem[] {
  const out: ExplorationOptionItem[] = [];
  const seen = new Set<string>();
  for (const item of extractArrayItems(raw).slice(0, 200)) {
    const extracted = extractOptionFromItem(item, fieldCandidates);
    if (!extracted || seen.has(extracted.value)) continue;
    seen.add(extracted.value);
    out.push({ key: extracted.value, value: extracted.value, label: extracted.label });
  }
  return out;
}

function firstNonEmptyField(sources: ReadonlyArray<Record<string, unknown>>, keys: readonly string[]): string {
  for (const src of sources) {
    for (const key of keys) {
      const val = src[key];
      if (val !== undefined && val !== null && String(val).trim()) return String(val).trim();
    }
  }
  return '';
}

function parseDatadogRecordFields(item: Record<string, unknown>) {
  const attrs = item.attributes && typeof item.attributes === 'object' ? (item.attributes as Record<string, unknown>) : item;
  const nested = attrs.attributes && typeof attrs.attributes === 'object' ? (attrs.attributes as Record<string, unknown>) : attrs;
  const sources = [attrs, nested, item];
  return {
    id: item.id,
    service: firstNonEmptyField(sources, ['service']),
    env: firstNonEmptyField(sources, ['env']),
    host: firstNonEmptyField(sources, ['host']),
    traceId: firstNonEmptyField(sources, ['trace_id', 'dd.trace_id']),
    spanId: firstNonEmptyField(sources, ['span_id', 'dd.span_id']),
    resource: firstNonEmptyField(sources, ['resource_name', 'http.url']),
    errKind: firstNonEmptyField([nested, attrs], ['error.kind', 'error.type', 'error_type']),
    status: firstNonEmptyField(sources, ['status', 'overall_state']),
    message: firstNonEmptyField(sources, ['message', 'name']),
    ts: firstNonEmptyField([attrs, item], ['timestamp']),
  };
}

function formatDatadogRecordLine(fields: ReturnType<typeof parseDatadogRecordFields>): string {
  const parts = [
    fields.ts ? `[${fields.ts}]` : '',
    fields.service ? `service=${fields.service}` : '',
    fields.status ? `status=${fields.status}` : '',
    fields.traceId ? `trace_id=${fields.traceId}` : '',
    fields.errKind ? `error=${fields.errKind}` : '',
    fields.message.slice(0, 280),
  ].filter(Boolean);
  return parts.join(' ');
}

function recordEntityIfPresent(buckets: Map<ExplorationEntityKind, Set<string>>, kind: ExplorationEntityKind, value: string): void {
  if (!value) return;
  const set = buckets.get(kind) ?? new Set<string>();
  set.add(value);
  buckets.set(kind, set);
}

function collectDatadogItem(
  item: unknown,
  idx: number,
  citationKind: ExplorationCitation['kind'],
  buckets: Map<ExplorationEntityKind, Set<string>>,
  citations: ExplorationCitation[],
  lines: string[],
): void {
  if (!item || typeof item !== 'object') {
    lines.push(`[${idx}] ${String(item).slice(0, 300)}`);
    return;
  }
  const fields = parseDatadogRecordFields(item as Record<string, unknown>);
  recordEntityIfPresent(buckets, 'service', fields.service);
  recordEntityIfPresent(buckets, 'env', fields.env);
  recordEntityIfPresent(buckets, 'host', fields.host);
  recordEntityIfPresent(buckets, 'trace_id', fields.traceId);
  recordEntityIfPresent(buckets, 'span_id', fields.spanId);
  recordEntityIfPresent(buckets, 'endpoint', fields.resource);
  recordEntityIfPresent(buckets, 'error', fields.errKind);

  const ref = fields.traceId ? `datadog:trace:${fields.traceId}` : String(fields.id ?? `${fields.service || 'datadog'}:${idx}`);
  citations.push({
    kind: fields.traceId ? 'mcp_trace' : citationKind,
    ref,
    label: [fields.service, fields.status, fields.errKind || fields.resource].filter(Boolean).join(' · ') || undefined,
  });
  lines.push(formatDatadogRecordLine(fields));
}

function extractDatadogPayloadSummary(raw: unknown, citationKind: ExplorationCitation['kind'], selectedArgs: Record<string, unknown>) {
  const items = extractArrayItems(raw);
  const citations: ExplorationCitation[] = [];
  const buckets = new Map<ExplorationEntityKind, Set<string>>();
  const lines: string[] = [];

  for (const [idx, item] of items.slice(0, 25).entries()) {
    collectDatadogItem(item, idx, citationKind, buckets, citations, lines);
  }

  const harvestedEntities: Partial<Record<ExplorationEntityKind, string[]>> = {};
  for (const [kind, set] of buckets.entries()) {
    harvestedEntities[kind] = [...set];
  }
  const excerpt = lines.length > 0 ? lines.join('\n') : JSON.stringify(raw ?? null, null, 2).slice(0, 4_000);
  const queryLabel = typeof selectedArgs.query === 'string' ? selectedArgs.query : JSON.stringify(selectedArgs);
  return {
    summary: `Datadog returned ${items.length || (raw ? 1 : 0)} item(s) for ${queryLabel.slice(0, 140)}`,
    excerpt,
    citations,
    harvestedEntities,
  };
}

function applySearchLimitAndStatus(
  mapped: Record<string, unknown>,
  props: Record<string, Record<string, unknown>>,
  selectedArgs: Record<string, unknown>,
  includeStatusAndPageSize: boolean,
): void {
  if (typeof selectedArgs.limit === 'number') {
    if ('limit' in props) mapped.limit = selectedArgs.limit;
    if (includeStatusAndPageSize && 'page_size' in props) mapped.page_size = selectedArgs.limit;
  }
  const status = nonEmptyFacet(selectedArgs.status, true);
  if (includeStatusAndPageSize && 'status' in props && status) mapped.status = status;
}

function mapDatadogQuerySearchArgs(
  selectedArgs: Record<string, unknown>,
  descriptor: McpFacetToolDescriptor,
  includeStatusAndPageSize: boolean,
): Record<string, unknown> {
  const props = schemaProps(descriptor);
  const query = String(selectedArgs.query ?? '*');
  const mapped: Record<string, unknown> = 'filter' in props && !('query' in props) ? { filter: query } : { query };
  applyTimeRangeToSchema(mapped, props, selectedArgs.timeframe);
  applySearchLimitAndStatus(mapped, props, selectedArgs, includeStatusAndPageSize);
  for (const field of ['service', 'env'] as const) {
    if (field in props && typeof selectedArgs[field] === 'string') mapped[field] = selectedArgs[field];
  }
  return canonicalizeExplorationArgs(mapped, { orderedKeys: Object.keys(props), schemaProperties: props }).args;
}

function buildMonitorTags(selectedArgs: Record<string, unknown>): string[] {
  const tags: string[] = [];
  if (typeof selectedArgs.service === 'string') tags.push(`service:${selectedArgs.service}`);
  if (typeof selectedArgs.env === 'string') tags.push(`env:${selectedArgs.env}`);
  return tags;
}

function buildMonitorQueryString(state: string | null, tags: readonly string[]): string {
  const queryParts = state ? [`status:"${state}"`, ...tags] : tags;
  return queryParts.join(' ');
}

function mapMonitorListArgs(selectedArgs: Record<string, unknown>, descriptor: McpFacetToolDescriptor): Record<string, unknown> {
  const props = schemaProps(descriptor);
  const mapped: Record<string, unknown> = {};
  const state = typeof selectedArgs.state === 'string' && selectedArgs.state !== 'All' ? selectedArgs.state : null;
  const tags = buildMonitorTags(selectedArgs);

  if ('group_states' in props && state) mapped.group_states = state.toLowerCase();
  const queryStr = 'query' in props ? buildMonitorQueryString(state, tags) : '';
  if (queryStr) mapped.query = queryStr;
  if ('tags' in props && tags.length > 0) mapped.tags = tags.join(',');
  return canonicalizeExplorationArgs(mapped, { orderedKeys: Object.keys(props), schemaProperties: props }).args;
}

const DD_TIMEFRAME_PARAM: ExplorationParameterSpec = {
  name: 'timeframe',
  prompt: 'Choose the Datadog time window to inspect.',
  required: true,
  source: {
    kind: 'static_enum',
    options: [
      { key: '15m', value: '15m', label: 'Last 15 minutes (active incident)' },
      { key: '1h', value: '1h', label: 'Last 1 hour (recent regressions)' },
      { key: '6h', value: '6h', label: 'Last 6 hours (same-day window)' },
      { key: '24h', value: '24h', label: 'Last 24 hours (daily pattern)' },
      { key: '7d', value: '7d', label: 'Last 7 days (weekly trend)' },
    ],
  },
};

const DD_SERVICE_PARAM: ExplorationParameterSpec = {
  name: 'service',
  prompt: 'Choose the Datadog service to scope this query (or skip to search across services).',
  required: false,
  source: { kind: 'entity_pool', entityKinds: ['service'], includeCatalogKeys: ['dd_services'] },
  allowSkipOption: { description: 'Search across all services without restricting to a single service.' },
};

const DD_ENV_PARAM: ExplorationParameterSpec = {
  name: 'env',
  prompt: 'Choose the deployment environment to filter.',
  required: false,
  source: { kind: 'entity_pool', entityKinds: ['env'], includeCatalogKeys: ['dd_envs'] },
  allowSkipOption: { description: 'Do not restrict by environment (all envs).' },
};

const DD_LIMIT_PARAM: ExplorationParameterSpec = {
  name: 'limit',
  prompt: 'Choose how many records to retrieve.',
  required: true,
  source: {
    kind: 'discrete_buckets',
    buckets: [
      { label: '10 records (fast focused sample)', value: 10 },
      { label: '25 records (balanced inspection)', value: 25 },
      { label: '50 records (broad sweep)', value: 50 },
    ],
  },
};

export const DATADOG_FACET_PROFILE: McpFacetProfile = {
  id: 'datadog',
  description: 'Datadog read-only logs, traces/spans, monitors, and metrics exploration profile',
  matchesDescriptor(descriptor: McpFacetToolDescriptor): boolean {
    const haystack = `${descriptor.mcpName ?? ''} ${descriptor.name} ${descriptor.sourceName ?? ''}`.toLowerCase();
    return haystack.includes('datadog') || haystack.startsWith('dd_') || haystack.includes('_dd_');
  },
  catalogBindings: [
    {
      catalogKey: 'dd_services',
      entityKind: 'service',
      toolMatcher: /(?:list|get|search).*(?:service|catalog)/i,
      defaultArgs: {},
      extractOptions: (raw) => extractStringOptions(raw, ['name', 'service', 'service_name', 'id']),
    },
    {
      catalogKey: 'dd_monitors',
      entityKind: 'monitor',
      toolMatcher: /(?:list|get|search).*monitor/i,
      defaultArgs: {},
      extractOptions: (raw) => extractStringOptions(raw, ['name', 'title', 'id']),
    },
    {
      catalogKey: 'dd_hosts',
      entityKind: 'host',
      toolMatcher: /(?:list|get|search).*host/i,
      defaultArgs: {},
      extractOptions: (raw) => extractStringOptions(raw, ['name', 'host_name', 'host']),
    },
  ],
  toolBindings: [
    {
      id: 'dd_search_logs',
      role: 'probe',
      toolMatcher: /(?:search|query|list|get).*log/i,
      description: 'Query Datadog error and application logs by service, environment, status, timeframe, or trace ID.',
      parameters: [
        DD_SERVICE_PARAM,
        DD_ENV_PARAM,
        {
          name: 'status',
          prompt: 'Choose the log severity status filter.',
          required: true,
          source: {
            kind: 'static_enum',
            options: [
              { key: 'error', value: 'error', label: 'error — error logs only' },
              { key: 'critical', value: 'critical', label: 'critical — critical/fatal logs' },
              { key: 'warn', value: 'warn', label: 'warn — warnings' },
              { key: 'info', value: 'info', label: 'info — informational logs' },
              { key: 'all', value: 'all', label: 'all — all log severities' },
            ],
          },
        },
        DD_TIMEFRAME_PARAM,
        {
          name: 'focus',
          prompt: 'Optionally focus log search on a specific error, endpoint, symbol, or keyword from the entity pool.',
          required: false,
          source: { kind: 'entity_pool', entityKinds: ['error', 'endpoint', 'symbol', 'term'] },
          allowSkipOption: { description: 'No extra text/error focus term.' },
        },
        {
          name: 'traceId',
          prompt: 'Optionally filter logs by a specific trace_id discovered earlier.',
          required: false,
          source: { kind: 'entity_pool', entityKinds: ['trace_id'] },
          allowSkipOption: { description: 'Do not filter to a single trace_id.' },
        },
        DD_LIMIT_PARAM,
        {
          name: 'query',
          prompt: 'Compiled Datadog log query',
          required: true,
          source: { kind: 'composed_query', build: (selectedArgs) => buildDatadogQueryString(selectedArgs, false) },
        },
      ],
      canonicalizeArgs: (selectedArgs) =>
        canonicalizeExplorationArgs(selectedArgs, {
          orderedKeys: ['service', 'env', 'status', 'timeframe', 'focus', 'traceId', 'limit', 'query'],
          ignoreForSemanticKey: ['limit'],
          omitStringValues: ['', 'all'],
          normalizeValues: { query: normalizeFacetQueryString },
        }),
      mapArgs: (selectedArgs, descriptor) => mapDatadogQuerySearchArgs(selectedArgs, descriptor, true),
      formatResult: (raw, selectedArgs) => extractDatadogPayloadSummary(raw, 'mcp_log', selectedArgs),
    },
    {
      id: 'dd_search_traces',
      role: 'probe',
      toolMatcher: /(?:search|query|list).*(?:trace|span)/i,
      description: 'Query Datadog APM distributed traces and failing or slow spans by service, environment, status, and latency.',
      parameters: [
        DD_SERVICE_PARAM,
        DD_ENV_PARAM,
        {
          name: 'status',
          prompt: 'Choose the span/trace status filter.',
          required: true,
          source: {
            kind: 'static_enum',
            options: [
              { key: 'error', value: 'error', label: 'error — failing traces/spans only' },
              { key: 'ok', value: 'ok', label: 'ok — successful traces/spans' },
              { key: 'all', value: 'all', label: 'all — all traces/spans' },
            ],
          },
        },
        {
          name: 'minDurationMs',
          prompt: 'Choose a minimum latency threshold to filter slow spans.',
          required: false,
          source: {
            kind: 'discrete_buckets',
            buckets: [
              { label: '0ms (any duration)', value: 0 },
              { label: '>= 100ms', value: 100 },
              { label: '>= 500ms', value: 500 },
              { label: '>= 1000ms (1s+)', value: 1000 },
              { label: '>= 5000ms (5s+)', value: 5000 },
            ],
          },
          allowSkipOption: { description: 'Do not filter by duration.' },
        },
        {
          name: 'endpoint',
          prompt: 'Optionally scope traces to a discovered endpoint or resource name.',
          required: false,
          source: { kind: 'entity_pool', entityKinds: ['endpoint', 'symbol'] },
          allowSkipOption: { description: 'Search across all endpoints/resources.' },
        },
        DD_TIMEFRAME_PARAM,
        DD_LIMIT_PARAM,
        {
          name: 'query',
          prompt: 'Compiled Datadog span query',
          required: true,
          source: { kind: 'composed_query', build: (selectedArgs) => buildDatadogQueryString(selectedArgs, true) },
        },
      ],
      canonicalizeArgs: (selectedArgs) =>
        canonicalizeExplorationArgs(selectedArgs, {
          orderedKeys: ['service', 'env', 'status', 'minDurationMs', 'endpoint', 'timeframe', 'limit', 'query'],
          ignoreForSemanticKey: ['limit'],
          omitStringValues: ['', 'all'],
          normalizeValues: { query: normalizeFacetQueryString },
        }),
      mapArgs: (selectedArgs, descriptor) => mapDatadogQuerySearchArgs(selectedArgs, descriptor, false),
      formatResult: (raw, selectedArgs) => extractDatadogPayloadSummary(raw, 'mcp_trace', selectedArgs),
    },
    {
      id: 'dd_get_trace',
      role: 'inspect',
      toolMatcher: /(?:get|fetch|inspect|read).*(?:trace|span)/i,
      description: 'Fetch full Datadog trace spans and stack traces for a discovered trace ID.',
      parameters: [
        {
          name: 'traceId',
          prompt: 'Select the trace_id(s) to inspect in full detail.',
          required: true,
          source: { kind: 'entity_pool', entityKinds: ['trace_id'] },
          beam: { maxFanOut: 3, minProbability: 0.15 },
        },
      ],
      mapArgs(selectedArgs, descriptor) {
        const props = schemaProps(descriptor);
        const traceId = String(selectedArgs.traceId ?? '');
        if ('trace_id' in props) return { trace_id: traceId };
        if ('traceId' in props) return { traceId };
        if ('id' in props) return { id: traceId };
        return { trace_id: traceId };
      },
      formatResult: (raw, selectedArgs) => extractDatadogPayloadSummary(raw, 'mcp_trace', selectedArgs),
    },
    {
      id: 'dd_list_monitors',
      role: 'probe',
      toolMatcher: /(?:list|search|get).*monitor/i,
      description: 'Inspect Datadog monitors filtered by alert state, service, or environment.',
      parameters: [
        {
          name: 'state',
          prompt: 'Choose which monitor state to inspect.',
          required: true,
          source: {
            kind: 'static_enum',
            options: [
              { key: 'Alert', value: 'Alert', label: 'Alert — firing monitors' },
              { key: 'Warn', value: 'Warn', label: 'Warn — warning monitors' },
              { key: 'No Data', value: 'No Data', label: 'No Data — silent monitors' },
              { key: 'All', value: 'All', label: 'All — all monitor states' },
            ],
          },
        },
        DD_SERVICE_PARAM,
        DD_ENV_PARAM,
      ],
      canonicalizeArgs: (selectedArgs) =>
        canonicalizeExplorationArgs(selectedArgs, { orderedKeys: ['state', 'service', 'env'], omitStringValues: ['', 'all'] }),
      mapArgs: mapMonitorListArgs,
      formatResult: (raw, selectedArgs) => extractDatadogPayloadSummary(raw, 'mcp_monitor', selectedArgs),
    },
    {
      id: 'dd_query_metrics',
      role: 'probe',
      toolMatcher: /(?:query|get|fetch).*metric/i,
      description: 'Query Datadog timeseries metrics using selected metric name, aggregator, service, env, and timeframe.',
      parameters: [
        {
          name: 'metric',
          prompt: 'Select the metric name to query.',
          required: true,
          source: { kind: 'entity_pool', entityKinds: ['metric'], includeCatalogKeys: ['dd_metrics'] },
        },
        {
          name: 'aggregator',
          prompt: 'Choose the timeseries aggregation function.',
          required: true,
          source: {
            kind: 'static_enum',
            options: [
              { key: 'avg', value: 'avg', label: 'avg (mean)' },
              { key: 'max', value: 'max', label: 'max (peak)' },
              { key: 'p95', value: 'p95', label: 'p95 (95th percentile)' },
              { key: 'sum', value: 'sum', label: 'sum (total)' },
            ],
          },
        },
        DD_SERVICE_PARAM,
        DD_ENV_PARAM,
        DD_TIMEFRAME_PARAM,
        {
          name: 'query',
          prompt: 'Compiled Datadog metric query',
          required: true,
          source: {
            kind: 'composed_query',
            build: (selectedArgs) => {
              const agg = String(selectedArgs.aggregator ?? 'avg');
              const metric = String(selectedArgs.metric ?? '');
              const tags = [
                typeof selectedArgs.service === 'string' ? `service:${selectedArgs.service}` : '',
                typeof selectedArgs.env === 'string' ? `env:${selectedArgs.env}` : '',
              ].filter(Boolean);
              return `${agg}:${metric}{${tags.length ? tags.join(',') : '*'}}`;
            },
          },
        },
      ],
      mapArgs(selectedArgs, descriptor) {
        const props = schemaProps(descriptor);
        const mapped: Record<string, unknown> = { query: String(selectedArgs.query ?? '') };
        applyTimeRangeToSchema(mapped, props, selectedArgs.timeframe);
        return mapped;
      },
      formatResult: (raw, selectedArgs) => extractDatadogPayloadSummary(raw, 'mcp_metric', selectedArgs),
    },
  ],
};
