import { isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import type { RawAcpProviderRow, RawLilkaCallRow } from '../repositories/usage-store.repository';
import type { DedupLilkaCall } from './usage-project-matcher.service';
import { toBuckets } from './usage-time-bucket.helper';

export type EnrichableLilkaCall = DedupLilkaCall & {
  providerId: string | null;
  providerName: string;
  providerKey: string;
  acpProviderId: string | null;
  credentialId: string | null;
  billingMode: string | null;
  openRouterId: string | null;
  pricePerMTokensIn: number | null;
  pricePerMTokensOut: number | null;
  pricePerMTokensCachedIn: number | null;
  recordedCostUsd: number | null;
  isHome: boolean;
  hookCall: boolean;
  hasMeasuredTokens: boolean;
  localDay: string;
  localWeek: string;
  localMonth: string;
};

type LilkaTokenBreakdown = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  hasMeasuredTokens: boolean;
  hasExactTokens: boolean;
};

type LilkaCallIdentity = {
  acpSessionId: string | null;
  acpProviderId: string | null;
  cwd: string | null;
  providerName: string;
  providerKey: string;
  rawModel: string;
  hasGenericModel: boolean;
};

const SQLITE_UTC_DATETIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/;

const ACP_PROVIDER_KEY_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(?:claude-acp|claude-code|claude$)/, 'claude'],
  [/^kiro(?:-cli|-acp)?$/, 'kiro'],
  [/^codex(?:-acp|-cli)?$/, 'codex'],
  [/^antigravity(?:-acp)?$/, 'antigravity'],
  [/^opencode/, 'opencode'],
  [/^kilo/, 'kilo'],
  [/^gemini/, 'gemini-cli'],
];

export function parseTimestampMs(value: string | Date | number | null | undefined, fallbackMs: number): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : fallbackMs;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : fallbackMs;
  }
  if (typeof value === 'string') {
    return parseStringTimestampMs(value, fallbackMs);
  }
  return fallbackMs;
}

function parseStringTimestampMs(raw: string, fallbackMs: number): number {
  const trimmed = raw.trim();
  if (!trimmed) return fallbackMs;
  const iso = SQLITE_UTC_DATETIME.test(trimmed) ? `${trimmed.replace(' ', 'T')}Z` : trimmed;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : fallbackMs;
}

export function parseJsonObject(value: unknown): Record<string, unknown> | null {
  if (!value) return null;
  if (typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value !== 'string') return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function unwrapUsageObject(raw: unknown): Record<string, unknown> | null {
  const parsed = parseJsonObject(raw);
  if (!parsed) return null;
  const nested = parsed.usage;
  if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
    return { ...parsed, ...(nested as Record<string, unknown>) };
  }
  return parsed;
}

export function observedNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

export function observedString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function normalizeProviderKey(value: string | null | undefined): string {
  const cleaned = (value ?? '').trim().toLowerCase();
  if (!cleaned) return 'unknown';
  return cleaned.replace(/-account$/, '');
}

export function normalizeAcpProviderKey(value: string | null | undefined): string {
  const cleaned = normalizeProviderKey(value);
  const slug = cleaned.replace(/[\s_]+/g, '-');
  for (const [pattern, canonical] of ACP_PROVIDER_KEY_RULES) {
    if (pattern.test(slug)) return canonical;
  }
  return cleaned;
}

function firstObservedString(candidates: ReadonlyArray<unknown>): string | null {
  for (const candidate of candidates) {
    const found = observedString(candidate);
    if (found) return found;
  }
  return null;
}

function shouldSubtractCachedFromInput(
  providerKind: string | null,
  rawInput: number | null,
  rawCached: number,
  rawOutput: number | null,
  explicitTotal: number | null,
): boolean {
  if (rawInput === null || rawCached <= 0) return false;
  if (providerKind !== 'acp') return true;
  if (rawInput < rawCached) return false;
  if (explicitTotal === null) return true;
  return explicitTotal === rawInput + (rawOutput ?? 0);
}

function splitInputAndCacheRead(rawInput: number | null, rawCached: number, subtractCached: boolean): { inputTokens: number; cacheReadTokens: number } {
  if (rawInput === null) return { inputTokens: 0, cacheReadTokens: rawCached };
  if (!subtractCached) return { inputTokens: rawInput, cacheReadTokens: rawCached };
  const cacheReadTokens = Math.min(rawInput, rawCached);
  return { inputTokens: Math.max(0, rawInput - cacheReadTokens), cacheReadTokens };
}

function firstObservedNumber(candidates: ReadonlyArray<unknown>): number | null {
  for (const candidate of candidates) {
    const found = observedNumber(candidate);
    if (found !== null) return found;
  }
  return null;
}

function resolveLilkaTokenBreakdown(usage: Record<string, unknown>, providerKind: string | null): LilkaTokenBreakdown {
  const rawInput = firstObservedNumber([usage.inputTokens, usage.promptTokens]);
  const rawOutput = firstObservedNumber([usage.outputTokens, usage.completionTokens]);
  const rawCached = observedNumber(usage.cachedInputTokens) ?? 0;
  const cacheWriteTokens = observedNumber(usage.cacheWriteTokens) ?? 0;
  const reasoningTokens = observedNumber(usage.reasoningTokens) ?? 0;
  const explicitTotal = observedNumber(usage.totalTokens);

  const subtractCached = shouldSubtractCachedFromInput(providerKind, rawInput, rawCached, rawOutput, explicitTotal);
  const { inputTokens, cacheReadTokens } = splitInputAndCacheRead(rawInput, rawCached, subtractCached);
  const outputTokens = rawOutput ?? 0;
  const totalTokens = explicitTotal ?? inputTokens + cacheReadTokens + cacheWriteTokens + outputTokens;
  const hasMeasuredTokens = rawInput !== null && rawOutput !== null;

  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    reasoningTokens,
    totalTokens,
    hasMeasuredTokens,
    hasExactTokens: hasMeasuredTokens && usage.tokenAccuracy !== 'estimated',
  };
}

function resolveLilkaRawModel(row: RawLilkaCallRow, acpModel: string | null): { rawModel: string; hasGenericModel: boolean } {
  const isAcp = row.providerKind === 'acp';
  const modelName = observedString(row.modelName);
  const fallbackModel = isAcp ? 'unknown' : (observedString(row.modelId) ?? 'unknown');
  const rawModel = modelName ?? acpModel ?? fallbackModel;
  const hasGenericModel = Boolean(isAcp && !acpModel);
  return { rawModel, hasGenericModel };
}

function resolveAcpContext(
  usage: Record<string, unknown>,
  traceMetadata: Record<string, unknown> | null,
  acpProvidersById: ReadonlyMap<string, RawAcpProviderRow>,
) {
  const meta = traceMetadata ?? {};
  const acpSessionId = firstObservedString([usage.acpSessionId, usage.sessionId, meta.acpSessionId, meta.sessionId]);
  const acpProviderId = firstObservedString([usage.acpProviderId, meta.acpProviderId]);
  const acpRow = acpProviderId ? acpProvidersById.get(acpProviderId) : undefined;
  const acpRegistryId = firstObservedString([acpRow?.registryId, usage.acpRegistryId, meta.acpRegistryId]);
  const acpProviderName = firstObservedString([acpRow?.name, usage.acpProviderName, meta.acpProviderName]);
  return { acpSessionId, acpProviderId, acpRegistryId, acpProviderName };
}

function resolveLilkaCallIdentity(
  row: RawLilkaCallRow,
  usage: Record<string, unknown>,
  traceMetadata: Record<string, unknown> | null,
  acpProvidersById: ReadonlyMap<string, RawAcpProviderRow>,
): LilkaCallIdentity {
  const isAcp = row.providerKind === 'acp';
  const acpModel = isAcp ? observedString(usage.acpModel) : null;
  const acp = resolveAcpContext(usage, traceMetadata, acpProvidersById);
  const meta = traceMetadata ?? {};
  const cwd = firstObservedString([usage.cwd, meta.cwd, meta.workspacePath, row.projectLocalFolderPath]);

  const providerName = firstObservedString([row.providerName, acp.acpProviderName]) ?? (isAcp ? 'ACP' : 'Unknown');
  const rawProviderKeySource = firstObservedString([row.providerName, acp.acpRegistryId, acp.acpProviderName, isAcp ? 'acp' : row.providerKind]);
  const providerKey = isAcp ? normalizeAcpProviderKey(rawProviderKeySource) : normalizeProviderKey(rawProviderKeySource);
  const { rawModel, hasGenericModel } = resolveLilkaRawModel(row, acpModel);

  return { acpSessionId: acp.acpSessionId, acpProviderId: acp.acpProviderId, cwd, providerName, providerKey, rawModel, hasGenericModel };
}

function extractRecordedCostUsd(usage: Record<string, unknown>): number | null {
  if (usage.costStatus === 'local' || usage.costStatus === 'unavailable') return null;
  return observedNumber(usage.costUsd);
}

function resolveProjectLabel(row: RawLilkaCallRow): string {
  const explicitName = observedString(row.projectName);
  if (explicitName) return explicitName;
  return row.projectId ? `Project ${row.projectId.slice(0, 8)}` : 'Unassigned';
}

function resolveCallTimestamps(row: RawLilkaCallRow, nowMs: number): { occurredAtMs: number; startedAtMs: number; completedAtMs: number } {
  const occurredAtMs = parseTimestampMs(row.createdAt, nowMs);
  const startedAtMs = parseTimestampMs(row.startedAt ?? row.createdAt, occurredAtMs);
  const rawCompleted = row.completedAt != null ? parseTimestampMs(row.completedAt, occurredAtMs) : occurredAtMs;
  const completedAtMs = Math.max(startedAtMs, rawCompleted);
  return { occurredAtMs, startedAtMs, completedAtMs };
}

function resolveRowPricingDefaults(row: RawLilkaCallRow) {
  return {
    providerId: row.providerId ?? null,
    openRouterId: row.openRouterId ?? null,
    pricePerMTokensIn: row.pricePerMTokensIn ?? null,
    pricePerMTokensOut: row.pricePerMTokensOut ?? null,
    pricePerMTokensCachedIn: row.pricePerMTokensCachedIn ?? null,
  };
}

export function buildEnrichableLilkaCall(
  row: RawLilkaCallRow,
  acpProvidersById: ReadonlyMap<string, RawAcpProviderRow>,
  tz: string,
  nowMs: number,
): EnrichableLilkaCall | null {
  const usage = unwrapUsageObject(row.usage);
  if (!usage) return null;

  const traceMetadata = parseJsonObject(row.traceMetadata);
  const { occurredAtMs, startedAtMs, completedAtMs } = resolveCallTimestamps(row, nowMs);
  const buckets = toBuckets(occurredAtMs, tz);
  const tokens = resolveLilkaTokenBreakdown(usage, row.providerKind);
  const identity = resolveLilkaCallIdentity(row, usage, traceMetadata, acpProvidersById);
  const isHome = Boolean(row.projectLocalFolderPath && isHomeProjectPath(row.projectLocalFolderPath));
  const billingMode = row.billingMode ?? (usage.costStatus === 'local' ? 'local' : null);

  return {
    id: row.id,
    providerKind: row.providerKind ?? null,
    acpSessionId: identity.acpSessionId,
    cwd: identity.cwd,
    projectId: row.projectId ?? null,
    projectName: resolveProjectLabel(row),
    occurredAtMs,
    startedAtMs,
    completedAtMs,
    rawModel: identity.rawModel,
    hasGenericModel: identity.hasGenericModel,
    inputTokens: tokens.inputTokens,
    outputTokens: tokens.outputTokens,
    cacheReadTokens: tokens.cacheReadTokens,
    cacheWriteTokens: tokens.cacheWriteTokens,
    cacheWrite1hTokens: 0,
    reasoningTokens: tokens.reasoningTokens,
    totalTokens: tokens.totalTokens,
    providerCredits: 0,
    hasExactTokens: tokens.hasExactTokens,
    ...resolveRowPricingDefaults(row),
    providerName: identity.providerName,
    providerKey: identity.providerKey,
    acpProviderId: identity.acpProviderId,
    credentialId: row.credentialId ?? null,
    billingMode,
    recordedCostUsd: extractRecordedCostUsd(usage),
    isHome,
    hookCall: Boolean(row.hookCall),
    hasMeasuredTokens: tokens.hasMeasuredTokens,
    ...buckets,
  };
}

export function buildEnrichableLilkaCalls(
  rows: readonly RawLilkaCallRow[],
  acpProvidersById: ReadonlyMap<string, RawAcpProviderRow>,
  tz: string,
  nowMs: number,
): EnrichableLilkaCall[] {
  const out: EnrichableLilkaCall[] = [];
  for (const row of rows) {
    const built = buildEnrichableLilkaCall(row, acpProvidersById, tz, nowMs);
    if (built) out.push(built);
  }
  return out;
}
