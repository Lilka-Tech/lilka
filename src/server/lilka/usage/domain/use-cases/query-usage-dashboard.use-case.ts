import { Injectable } from '@nestjs/common';
import type { UsageSyncRunStatus } from '../entities/usage-sync-run.entity';
import { UsageBillingCategory } from '../enums/usage-billing-category.enum';
import { UsagePricingMethod } from '../enums/usage-pricing-method.enum';
import { UsageStoreRepository } from '../repositories/usage-store.repository';
import { sanitizeOptionalUsageError } from '../services/usage-error-sanitizer.helper';
import type { UsagePricingEngineInstance } from '../services/usage-pricing-engine.service';
import type { ProjectPathIndex } from '../services/usage-project-matcher.service';
import type { PeriodSavingsSummary } from '../services/usage-savings-calculator.service';
import {
  countRangeDays,
  listDaysBetween,
  listMonthsBetween,
  listWeeksBetween,
  previousDateRange,
  resolveDateRange,
  toBuckets,
  type UsageDateRangePreset,
  type UsageGranularity,
} from '../services/usage-time-bucket.helper';
import {
  type ConfiguredQuotaCardView,
  type LiveQuotaCardView,
  QueryUsageQuotasUseCase,
  type UnifiedUsageRecord,
  type UsageSecondaryFilterCriteria,
} from './query-usage-quotas.use-case';

export type UsageDashboardScope = 'all' | 'lilka' | 'other' | 'project' | 'unassigned';

export type QueryUsageDashboardInput = {
  range?: UsageDateRangePreset;
  from?: string | null;
  to?: string | null;
  granularity?: UsageGranularity;
  scope?: UsageDashboardScope;
  projectId?: string | null;
  origin?: 'all' | 'lilka' | 'external' | null;
  source?: string | null;
  provider?: string | null;
  billingCategory?: UsageBillingCategory | null;
  nowMs?: number;
};

export type UsageDashboardTotals = {
  requests: number;
  hookCalls: number;
  unmeasuredCalls: number;
  localCalls: number;
  pricedCalls: number;
  unpricedCalls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  providerCredits: number;
  apiEquivUsd: number;
  exactApiEquivUsd: number;
  estimatedApiEquivUsd: number;
  meteredSpendUsd: number;
  subscriptionApiEquivUsd: number;
  enterpriseApiEquivUsd: number;
  freeApiEquivUsd: number;
  localApiEquivUsd: number;
};

export type UsageTodaySummary = {
  day: string;
  requests: number;
  totalTokens: number;
  apiEquivUsd: number;
  meteredSpendUsd: number;
};

export type UsagePeriodComparison = {
  fromDay: string;
  toDay: string;
  prevApiEquivUsd: number;
  prevMeteredSpendUsd: number;
  prevTotalTokens: number;
  prevRequests: number;
  apiEquivDeltaPct: number | null;
  tokensDeltaPct: number | null;
  requestsDeltaPct: number | null;
};

export type BillingCategoryNumberMap = {
  metered: number;
  subscription: number;
  enterprise: number;
  free: number;
  local: number;
  unknown: number;
};

export type UsageTimeSeriesBucket = {
  bucket: string;
  requests: number;
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  cacheTokens: number;
  apiEquivUsd: number;
  meteredSpendUsd: number;
  providerCredits: number;
  byBillingCategoryUsd: BillingCategoryNumberMap;
  byBillingCategoryTokens: BillingCategoryNumberMap;
};

export type UsageProjectProviderChip = {
  providerKey: string;
  providerName: string;
  billingCategory: UsageBillingCategory;
  requests: number;
  totalTokens: number;
  apiEquivUsd: number;
  directSpendUsd: number;
  sharePct: number;
};

export type UsageProjectSummary = {
  projectId: string | null;
  projectName: string;
  projectKind: 'lilka' | 'external' | 'unassigned';
  isHome: boolean;
  requests: number;
  totalTokens: number;
  apiEquivUsd: number;
  directSpendUsd: number;
  pricedCalls: number;
  unpricedCalls: number;
  modelCount: number;
  providerBreakdown: UsageProjectProviderChip[];
};

export type UsageModelRow = {
  rawModel: string;
  resolvedModel: string | null;
  pricingMethod: UsagePricingMethod;
  sources: string[];
  providers: string[];
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  apiEquivUsd: number;
  directSpendUsd: number;
  promptPerMillion: number | null;
  completionPerMillion: number | null;
};

export type UsageProviderSummary = {
  providerKey: string;
  providerId: string | null;
  providerName: string;
  sources: string[];
  billingCategory: UsageBillingCategory;
  subscriptionId: string | null;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  providerCredits: number;
  apiEquivUsd: number;
  directSpendUsd: number;
  pricedCalls: number;
  unpricedCalls: number;
  accuracyMode: 'exact' | 'estimated' | 'mixed';
  lastEventAtMs: number | null;
  models: UsageModelRow[];
};

export type UsageBillingCategorySummary = {
  category: UsageBillingCategory;
  requests: number;
  totalTokens: number;
  apiEquivUsd: number;
  directSpendUsd: number;
};

export type AvailableUsageProviderOption = {
  providerKey: string;
  providerName: string;
  billingCategory: UsageBillingCategory;
  requests: number;
  apiEquivUsd: number;
};

export type UsageSyncRunView = {
  source: string;
  status: UsageSyncRunStatus;
  eventsUpserted: number;
  durationMs: number;
  errorCode: string | null;
  errorDetail: string | null;
  lastSyncAtMs: number;
};

export type UsageDashboardMeta = {
  generatedAt: string;
  timezone: string;
  granularity: UsageGranularity;
  range: UsageDateRangePreset;
  fromDay: string | null;
  toDay: string;
  rangeDays: number;
  scope: UsageDashboardScope;
  selectedProjectId: string | null;
  deduplicatedAcpEvents: number;
  enrichedAcpCalls: number;
  openRouterCatalog: {
    modelCount: number;
    fetchedAtMs: number | null;
  };
  syncRuns: UsageSyncRunView[];
  externalSyncEnabled: boolean;
  liveQuotasEnabled: boolean;
};

export type UsageDashboardResponse = {
  totals: UsageDashboardTotals;
  savings: PeriodSavingsSummary;
  today: UsageTodaySummary;
  comparison: UsagePeriodComparison | null;
  series: UsageTimeSeriesBucket[];
  projects: UsageProjectSummary[];
  providers: UsageProviderSummary[];
  models: UsageModelRow[];
  byBillingCategory: UsageBillingCategorySummary[];
  availableProviders: AvailableUsageProviderOption[];
  quotas: {
    liveQuotas: LiveQuotaCardView[];
    configuredQuotas: ConfiguredQuotaCardView[];
  };
  meta: UsageDashboardMeta;
};

type NormalizedDashboardQuery = {
  nowMs: number;
  range: UsageDateRangePreset;
  from: string | null;
  to: string | null;
  granularity: UsageGranularity;
  scope: UsageDashboardScope;
  selectedProjectId: string | null;
  secondaryFilters: Required<UsageSecondaryFilterCriteria>;
};

const UNASSIGNED_PROJECT_KEY = '__unassigned__';
const ALL_BILLING_CATEGORIES: readonly UsageBillingCategory[] = [
  UsageBillingCategory.METERED,
  UsageBillingCategory.SUBSCRIPTION,
  UsageBillingCategory.ENTERPRISE,
  UsageBillingCategory.FREE,
  UsageBillingCategory.LOCAL,
  UsageBillingCategory.UNKNOWN,
];

const EXACT_PRICING_METHODS = new Set<UsagePricingMethod>([
  UsagePricingMethod.CONFIGURED,
  UsagePricingMethod.OPENROUTER_EXACT,
  UsagePricingMethod.OPENROUTER_FREE_TO_PAID,
  UsagePricingMethod.CURSOR_RETAIL,
]);

function roundUsd(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 10_000) / 10_000;
}

function round3(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 1000) / 1000;
}

function round2(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

function round1(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 10) / 10;
}

function pctDelta(current: number, previous: number): number | null {
  if (!Number.isFinite(previous) || previous <= 0) return null;
  return round1(((current - previous) / previous) * 100);
}

function providerCompositeKey(rec: Pick<UnifiedUsageRecord, 'subscriptionId' | 'providerKey' | 'billingCategory'>): string {
  return rec.subscriptionId ? `sub:${rec.subscriptionId}` : `${rec.providerKey}:${rec.billingCategory}`;
}

function emptyBillingCategoryMap(): BillingCategoryNumberMap {
  return { metered: 0, subscription: 0, enterprise: 0, free: 0, local: 0, unknown: 0 };
}

function emptyTotals(): UsageDashboardTotals {
  return {
    requests: 0,
    hookCalls: 0,
    unmeasuredCalls: 0,
    localCalls: 0,
    pricedCalls: 0,
    unpricedCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    providerCredits: 0,
    apiEquivUsd: 0,
    exactApiEquivUsd: 0,
    estimatedApiEquivUsd: 0,
    meteredSpendUsd: 0,
    subscriptionApiEquivUsd: 0,
    enterpriseApiEquivUsd: 0,
    freeApiEquivUsd: 0,
    localApiEquivUsd: 0,
  };
}

function normalizeSecondaryFilters(opts: QueryUsageDashboardInput): Required<UsageSecondaryFilterCriteria> {
  return {
    origin: opts.origin ?? 'all',
    source: opts.source ? opts.source.trim() || null : null,
    provider: opts.provider ? opts.provider.trim() || null : null,
    billingCategory: opts.billingCategory ?? null,
  };
}

function resolveDashboardScope(opts: QueryUsageDashboardInput): { scope: UsageDashboardScope; selectedProjectId: string | null } {
  const scope: UsageDashboardScope = opts.scope ?? (opts.projectId ? 'project' : 'all');
  const selectedProjectId = scope === 'project' ? (opts.projectId ?? null) : null;
  return { scope, selectedProjectId };
}

function normalizeDashboardQuery(input?: QueryUsageDashboardInput): NormalizedDashboardQuery {
  const opts = input ?? {};
  return {
    nowMs: opts.nowMs ?? Date.now(),
    range: opts.range ?? '30d',
    from: opts.from ?? null,
    to: opts.to ?? null,
    granularity: opts.granularity ?? 'daily',
    ...resolveDashboardScope(opts),
    secondaryFilters: normalizeSecondaryFilters(opts),
  };
}

function matchesProviderFilter(record: UnifiedUsageRecord, filter: string | null): boolean {
  if (!filter) return true;
  if (providerCompositeKey(record) === filter) return true;
  if (record.providerKey === filter || record.providerId === filter) return true;
  return record.subscriptionId !== null && `sub:${record.subscriptionId}` === filter;
}

function matchesSecondaryFilters(record: UnifiedUsageRecord, filters: Required<UsageSecondaryFilterCriteria>): boolean {
  if (filters.origin !== 'all' && record.origin !== filters.origin) return false;
  if (filters.source && record.source !== filters.source) return false;
  if (!matchesProviderFilter(record, filters.provider)) return false;
  return !filters.billingCategory || record.billingCategory === filters.billingCategory;
}

function matchesScopeFilter(record: UnifiedUsageRecord, scope: UsageDashboardScope, selectedProjectId: string | null): boolean {
  if (scope === 'all') return true;
  if (scope === 'lilka') return record.origin === 'lilka' || record.projectKind === 'lilka';
  if (scope === 'other') return record.origin !== 'lilka' && record.projectKind !== 'lilka';
  if (scope === 'unassigned') return record.projectId === null;
  return selectedProjectId !== null && record.projectId === selectedProjectId;
}

function addBillingCategoryTotals(totals: UsageDashboardTotals, rec: UnifiedUsageRecord): void {
  switch (rec.billingCategory) {
    case UsageBillingCategory.METERED:
      totals.meteredSpendUsd += rec.directSpendUsd;
      break;
    case UsageBillingCategory.SUBSCRIPTION:
      totals.subscriptionApiEquivUsd += rec.apiEquivUsd;
      break;
    case UsageBillingCategory.ENTERPRISE:
      totals.enterpriseApiEquivUsd += rec.apiEquivUsd;
      break;
    case UsageBillingCategory.FREE:
      totals.freeApiEquivUsd += rec.apiEquivUsd;
      break;
    case UsageBillingCategory.LOCAL:
      totals.localCalls += 1;
      totals.localApiEquivUsd += rec.apiEquivUsd;
      break;
    default:
      break;
  }
}

function roundDashboardTotals(totals: UsageDashboardTotals): UsageDashboardTotals {
  return {
    ...totals,
    providerCredits: round2(totals.providerCredits),
    apiEquivUsd: roundUsd(totals.apiEquivUsd),
    exactApiEquivUsd: roundUsd(totals.exactApiEquivUsd),
    estimatedApiEquivUsd: roundUsd(totals.estimatedApiEquivUsd),
    meteredSpendUsd: roundUsd(totals.meteredSpendUsd),
    subscriptionApiEquivUsd: roundUsd(totals.subscriptionApiEquivUsd),
    enterpriseApiEquivUsd: roundUsd(totals.enterpriseApiEquivUsd),
    freeApiEquivUsd: roundUsd(totals.freeApiEquivUsd),
    localApiEquivUsd: roundUsd(totals.localApiEquivUsd),
  };
}

function aggregateTotals(records: readonly UnifiedUsageRecord[]): UsageDashboardTotals {
  const totals = emptyTotals();
  for (const rec of records) {
    totals.requests += 1;
    if (rec.hookCall) totals.hookCalls += 1;
    if (!rec.hasMeasuredTokens) totals.unmeasuredCalls += 1;
    if (rec.pricingMethod === UsagePricingMethod.UNPRICED) totals.unpricedCalls += 1;
    else totals.pricedCalls += 1;

    totals.inputTokens += rec.inputTokens;
    totals.outputTokens += rec.outputTokens;
    totals.cacheReadTokens += rec.cacheReadTokens;
    totals.cacheWriteTokens += rec.cacheWriteTokens + rec.cacheWrite1hTokens;
    totals.reasoningTokens += rec.reasoningTokens;
    totals.totalTokens += rec.totalTokens;
    totals.providerCredits += rec.providerCredits;
    totals.apiEquivUsd += rec.apiEquivUsd;

    if (rec.tokenAccuracy === 'exact' && EXACT_PRICING_METHODS.has(rec.pricingMethod)) {
      totals.exactApiEquivUsd += rec.apiEquivUsd;
    } else {
      totals.estimatedApiEquivUsd += rec.apiEquivUsd;
    }
    addBillingCategoryTotals(totals, rec);
  }
  return roundDashboardTotals(totals);
}

function listGranularityBuckets(granularity: UsageGranularity, effectiveFrom: string | null, effectiveTo: string): string[] {
  if (!effectiveFrom || !effectiveTo || effectiveFrom > effectiveTo) return [];
  if (granularity === 'daily') return listDaysBetween(effectiveFrom, effectiveTo);
  if (granularity === 'weekly') return listWeeksBetween(effectiveFrom, effectiveTo);
  return listMonthsBetween(effectiveFrom.slice(0, 7), effectiveTo.slice(0, 7));
}

function createEmptySeriesBucket(bucket: string): UsageTimeSeriesBucket {
  return {
    bucket,
    requests: 0,
    totalTokens: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheTokens: 0,
    apiEquivUsd: 0,
    meteredSpendUsd: 0,
    providerCredits: 0,
    byBillingCategoryUsd: emptyBillingCategoryMap(),
    byBillingCategoryTokens: emptyBillingCategoryMap(),
  };
}

function resolveRecordBucketKey(rec: UnifiedUsageRecord, granularity: UsageGranularity): string {
  if (granularity === 'weekly') return rec.localWeek;
  if (granularity === 'monthly') return rec.localMonth;
  return rec.localDay;
}

function applyRecordToSeriesBucket(entry: UsageTimeSeriesBucket, rec: UnifiedUsageRecord): void {
  entry.requests += 1;
  entry.totalTokens += rec.totalTokens;
  entry.inputTokens += rec.inputTokens;
  entry.outputTokens += rec.outputTokens;
  entry.cacheTokens += rec.cacheReadTokens + rec.cacheWriteTokens + rec.cacheWrite1hTokens;
  entry.apiEquivUsd = roundUsd(entry.apiEquivUsd + rec.apiEquivUsd);
  if (rec.billingCategory === UsageBillingCategory.METERED) {
    entry.meteredSpendUsd = roundUsd(entry.meteredSpendUsd + rec.directSpendUsd);
  }
  entry.providerCredits = round2(entry.providerCredits + rec.providerCredits);
  entry.byBillingCategoryUsd[rec.billingCategory] = roundUsd(entry.byBillingCategoryUsd[rec.billingCategory] + rec.apiEquivUsd);
  entry.byBillingCategoryTokens[rec.billingCategory] += rec.totalTokens;
}

function buildTimeSeries(
  records: readonly UnifiedUsageRecord[],
  granularity: UsageGranularity,
  effectiveFrom: string | null,
  effectiveTo: string,
): UsageTimeSeriesBucket[] {
  const bucketMap = new Map<string, UsageTimeSeriesBucket>();
  for (const key of listGranularityBuckets(granularity, effectiveFrom, effectiveTo)) {
    bucketMap.set(key, createEmptySeriesBucket(key));
  }

  for (const rec of records) {
    const bucketKey = resolveRecordBucketKey(rec, granularity);
    let entry = bucketMap.get(bucketKey);
    if (!entry) {
      entry = createEmptySeriesBucket(bucketKey);
      bucketMap.set(bucketKey, entry);
    }
    applyRecordToSeriesBucket(entry, rec);
  }

  return [...bucketMap.values()].sort((left, right) => left.bucket.localeCompare(right.bucket));
}

function buildProjectsBreakdown(records: readonly UnifiedUsageRecord[], projectIndex?: ProjectPathIndex): UsageProjectSummary[] {
  const projectMap = new Map<string, { summary: UsageProjectSummary; models: Set<string>; providers: Map<string, UsageProjectProviderChip> }>();

  if (projectIndex) {
    for (const configured of projectIndex.byId.values()) {
      projectMap.set(configured.id, {
        summary: {
          projectId: configured.id,
          projectName: configured.name,
          projectKind: 'lilka',
          isHome: configured.isHome,
          requests: 0,
          totalTokens: 0,
          apiEquivUsd: 0,
          directSpendUsd: 0,
          pricedCalls: 0,
          unpricedCalls: 0,
          modelCount: 0,
          providerBreakdown: [],
        },
        models: new Set<string>(),
        providers: new Map<string, UsageProjectProviderChip>(),
      });
    }
  }

  for (const rec of records) {
    const key = rec.projectId ?? UNASSIGNED_PROJECT_KEY;
    let entry = projectMap.get(key);
    if (!entry) {
      entry = createProjectAccumulator(rec);
      projectMap.set(key, entry);
    }
    accumulateProjectRecord(entry, rec);
  }

  return [...projectMap.values()]
    .map(finalizeProjectSummary)
    .sort(
      (left, right) =>
        right.apiEquivUsd - left.apiEquivUsd ||
        right.totalTokens - left.totalTokens ||
        right.requests - left.requests ||
        left.projectName.localeCompare(right.projectName),
    );
}

function createProjectAccumulator(rec: UnifiedUsageRecord) {
  return {
    summary: {
      projectId: rec.projectId,
      projectName: rec.projectName,
      projectKind: rec.projectKind,
      isHome: rec.isHome,
      requests: 0,
      totalTokens: 0,
      apiEquivUsd: 0,
      directSpendUsd: 0,
      pricedCalls: 0,
      unpricedCalls: 0,
      modelCount: 0,
      providerBreakdown: [] as UsageProjectProviderChip[],
    },
    models: new Set<string>(),
    providers: new Map<string, UsageProjectProviderChip>(),
  };
}

function accumulateProjectRecord(entry: ReturnType<typeof createProjectAccumulator>, rec: UnifiedUsageRecord): void {
  entry.summary.requests += 1;
  entry.summary.totalTokens += rec.totalTokens;
  entry.summary.apiEquivUsd = roundUsd(entry.summary.apiEquivUsd + rec.apiEquivUsd);
  entry.summary.directSpendUsd = roundUsd(entry.summary.directSpendUsd + rec.directSpendUsd);
  if (rec.pricingMethod === UsagePricingMethod.UNPRICED) entry.summary.unpricedCalls += 1;
  else entry.summary.pricedCalls += 1;
  entry.models.add(`${rec.providerKey}:${rec.resolvedModel ?? rec.rawModel}`);

  const chipKey = providerCompositeKey(rec);
  let chip = entry.providers.get(chipKey);
  if (!chip) {
    chip = {
      providerKey: chipKey,
      providerName: rec.providerName,
      billingCategory: rec.billingCategory,
      requests: 0,
      totalTokens: 0,
      apiEquivUsd: 0,
      directSpendUsd: 0,
      sharePct: 0,
    };
    entry.providers.set(chipKey, chip);
  }
  chip.requests += 1;
  chip.totalTokens += rec.totalTokens;
  chip.apiEquivUsd = roundUsd(chip.apiEquivUsd + rec.apiEquivUsd);
  chip.directSpendUsd = roundUsd(chip.directSpendUsd + rec.directSpendUsd);
}

function finalizeProjectSummary(entry: ReturnType<typeof createProjectAccumulator>): UsageProjectSummary {
  entry.summary.modelCount = entry.models.size;
  const useUsd = entry.summary.apiEquivUsd > 0;
  const denominator = useUsd ? entry.summary.apiEquivUsd : entry.summary.totalTokens;
  entry.summary.providerBreakdown = [...entry.providers.values()]
    .map((chip) => ({
      ...chip,
      sharePct: denominator > 0 ? round1(((useUsd ? chip.apiEquivUsd : chip.totalTokens) / denominator) * 100) : 0,
    }))
    .sort((left, right) => right.apiEquivUsd - left.apiEquivUsd || right.totalTokens - left.totalTokens || left.providerName.localeCompare(right.providerName));
  return entry.summary;
}

function resolveModelRowRates(
  rec: UnifiedUsageRecord,
  engine: UsagePricingEngineInstance,
): { promptPerMillion: number | null; completionPerMillion: number | null } {
  const catalogRate = engine.getModelRateSummary(rec.resolvedModel);
  if (catalogRate) {
    return { promptPerMillion: round3(catalogRate.promptPerMillion), completionPerMillion: round3(catalogRate.completionPerMillion) };
  }
  const promptRate = rec.configuredPromptPerMillion;
  const completionRate = rec.configuredCompletionPerMillion;
  return {
    promptPerMillion: typeof promptRate === 'number' && Number.isFinite(promptRate) ? round3(promptRate) : null,
    completionPerMillion: typeof completionRate === 'number' && Number.isFinite(completionRate) ? round3(completionRate) : null,
  };
}

function buildModelsList(records: readonly UnifiedUsageRecord[], engine: UsagePricingEngineInstance, limit = 200): UsageModelRow[] {
  const modelMap = new Map<string, { row: UsageModelRow; sources: Set<string>; providers: Set<string> }>();

  for (const rec of records) {
    const key = `${rec.rawModel}::${rec.resolvedModel ?? ''}::${rec.pricingMethod}`;
    let entry = modelMap.get(key);
    if (!entry) {
      const rates = resolveModelRowRates(rec, engine);
      entry = {
        row: {
          rawModel: rec.rawModel,
          resolvedModel: rec.resolvedModel,
          pricingMethod: rec.pricingMethod,
          sources: [],
          providers: [],
          requests: 0,
          inputTokens: 0,
          outputTokens: 0,
          cacheTokens: 0,
          reasoningTokens: 0,
          totalTokens: 0,
          apiEquivUsd: 0,
          directSpendUsd: 0,
          ...rates,
        },
        sources: new Set<string>(),
        providers: new Set<string>(),
      };
      modelMap.set(key, entry);
    } else if (entry.row.promptPerMillion === null && rec.configuredPromptPerMillion != null) {
      const fallback = resolveModelRowRates(rec, engine);
      entry.row.promptPerMillion = fallback.promptPerMillion;
      entry.row.completionPerMillion = fallback.completionPerMillion;
    }

    entry.sources.add(rec.source);
    entry.providers.add(rec.providerName);
    entry.row.requests += 1;
    entry.row.inputTokens += rec.inputTokens;
    entry.row.outputTokens += rec.outputTokens;
    entry.row.cacheTokens += rec.cacheReadTokens + rec.cacheWriteTokens + rec.cacheWrite1hTokens;
    entry.row.reasoningTokens += rec.reasoningTokens;
    entry.row.totalTokens += rec.totalTokens;
    entry.row.apiEquivUsd = roundUsd(entry.row.apiEquivUsd + rec.apiEquivUsd);
    entry.row.directSpendUsd = roundUsd(entry.row.directSpendUsd + rec.directSpendUsd);
  }

  return [...modelMap.values()]
    .map((entry) => ({ ...entry.row, sources: [...entry.sources].sort(), providers: [...entry.providers].sort() }))
    .sort((left, right) => right.apiEquivUsd - left.apiEquivUsd || right.totalTokens - left.totalTokens || left.rawModel.localeCompare(right.rawModel))
    .slice(0, limit);
}

function createProviderAccumulator(groupKey: string, rec: UnifiedUsageRecord) {
  return {
    summary: {
      providerKey: groupKey,
      providerId: rec.providerId,
      providerName: rec.providerName,
      sources: [] as string[],
      billingCategory: rec.billingCategory,
      subscriptionId: rec.subscriptionId,
      requests: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      reasoningTokens: 0,
      totalTokens: 0,
      providerCredits: 0,
      apiEquivUsd: 0,
      directSpendUsd: 0,
      pricedCalls: 0,
      unpricedCalls: 0,
      accuracyMode: 'exact' as 'exact' | 'estimated' | 'mixed',
      lastEventAtMs: null as number | null,
      models: [] as UsageModelRow[],
    },
    sources: new Set<string>(),
    records: [] as UnifiedUsageRecord[],
    exactCount: 0,
    estimatedCount: 0,
  };
}

function accumulateProviderRecord(entry: ReturnType<typeof createProviderAccumulator>, rec: UnifiedUsageRecord): void {
  entry.sources.add(rec.source);
  entry.records.push(rec);
  entry.summary.requests += 1;
  entry.summary.inputTokens += rec.inputTokens;
  entry.summary.outputTokens += rec.outputTokens;
  entry.summary.cacheReadTokens += rec.cacheReadTokens;
  entry.summary.cacheWriteTokens += rec.cacheWriteTokens + rec.cacheWrite1hTokens;
  entry.summary.reasoningTokens += rec.reasoningTokens;
  entry.summary.totalTokens += rec.totalTokens;
  entry.summary.providerCredits = round2(entry.summary.providerCredits + rec.providerCredits);
  entry.summary.apiEquivUsd = roundUsd(entry.summary.apiEquivUsd + rec.apiEquivUsd);
  entry.summary.directSpendUsd = roundUsd(entry.summary.directSpendUsd + rec.directSpendUsd);
  if (rec.pricingMethod === UsagePricingMethod.UNPRICED) entry.summary.unpricedCalls += 1;
  else entry.summary.pricedCalls += 1;
  if (rec.tokenAccuracy === 'exact') entry.exactCount += 1;
  else entry.estimatedCount += 1;
  if (entry.summary.lastEventAtMs === null || rec.occurredAtMs > entry.summary.lastEventAtMs) {
    entry.summary.lastEventAtMs = rec.occurredAtMs;
  }
}

function resolveAccuracyMode(exactCount: number, estimatedCount: number): 'exact' | 'estimated' | 'mixed' {
  if (estimatedCount === 0) return 'exact';
  return exactCount === 0 ? 'estimated' : 'mixed';
}

function buildProvidersBreakdown(records: readonly UnifiedUsageRecord[], engine: UsagePricingEngineInstance): UsageProviderSummary[] {
  const providerMap = new Map<string, ReturnType<typeof createProviderAccumulator>>();

  for (const rec of records) {
    const groupKey = providerCompositeKey(rec);
    let entry = providerMap.get(groupKey);
    if (!entry) {
      entry = createProviderAccumulator(groupKey, rec);
      providerMap.set(groupKey, entry);
    }
    accumulateProviderRecord(entry, rec);
  }

  return [...providerMap.values()]
    .map((entry) => ({
      ...entry.summary,
      sources: [...entry.sources].sort(),
      accuracyMode: resolveAccuracyMode(entry.exactCount, entry.estimatedCount),
      models: buildModelsList(entry.records, engine, 50),
    }))
    .sort((left, right) => right.apiEquivUsd - left.apiEquivUsd || right.totalTokens - left.totalTokens || left.providerName.localeCompare(right.providerName));
}

function buildBillingCategoryBreakdown(records: readonly UnifiedUsageRecord[]): UsageBillingCategorySummary[] {
  const map = new Map<UsageBillingCategory, UsageBillingCategorySummary>();
  for (const category of ALL_BILLING_CATEGORIES) {
    map.set(category, { category, requests: 0, totalTokens: 0, apiEquivUsd: 0, directSpendUsd: 0 });
  }
  for (const rec of records) {
    const entry = map.get(rec.billingCategory) ?? map.get(UsageBillingCategory.UNKNOWN);
    if (!entry) continue;
    entry.requests += 1;
    entry.totalTokens += rec.totalTokens;
    entry.apiEquivUsd = roundUsd(entry.apiEquivUsd + rec.apiEquivUsd);
    entry.directSpendUsd = roundUsd(entry.directSpendUsd + rec.directSpendUsd);
  }
  return ALL_BILLING_CATEGORIES.map((category) => map.get(category)).filter((item): item is UsageBillingCategorySummary => item != null);
}

function buildAvailableProviders(records: readonly UnifiedUsageRecord[]): AvailableUsageProviderOption[] {
  const map = new Map<string, AvailableUsageProviderOption>();
  for (const rec of records) {
    const groupKey = providerCompositeKey(rec);
    let entry = map.get(groupKey);
    if (!entry) {
      entry = {
        providerKey: groupKey,
        providerName: rec.providerName,
        billingCategory: rec.billingCategory,
        requests: 0,
        apiEquivUsd: 0,
      };
      map.set(groupKey, entry);
    }
    entry.requests += 1;
    entry.apiEquivUsd = roundUsd(entry.apiEquivUsd + rec.apiEquivUsd);
  }
  return [...map.values()].sort((left, right) => right.apiEquivUsd - left.apiEquivUsd || right.requests - left.requests);
}

function buildPeriodComparison(
  allRecords: readonly UnifiedUsageRecord[],
  fromDay: string | null,
  toDay: string,
  currentTotals: UsageDashboardTotals,
  query: NormalizedDashboardQuery,
): UsagePeriodComparison | null {
  const prevRange = previousDateRange(fromDay, toDay);
  if (!prevRange) return null;

  const prevRecords = allRecords.filter(
    (rec) =>
      rec.localDay >= prevRange.fromDay &&
      rec.localDay <= prevRange.toDay &&
      matchesScopeFilter(rec, query.scope, query.selectedProjectId) &&
      matchesSecondaryFilters(rec, query.secondaryFilters),
  );
  const prevTotals = aggregateTotals(prevRecords);
  return {
    fromDay: prevRange.fromDay,
    toDay: prevRange.toDay,
    prevApiEquivUsd: prevTotals.apiEquivUsd,
    prevMeteredSpendUsd: prevTotals.meteredSpendUsd,
    prevTotalTokens: prevTotals.totalTokens,
    prevRequests: prevTotals.requests,
    apiEquivDeltaPct: pctDelta(currentTotals.apiEquivUsd, prevTotals.apiEquivUsd),
    tokensDeltaPct: pctDelta(currentTotals.totalTokens, prevTotals.totalTokens),
    requestsDeltaPct: pctDelta(currentTotals.requests, prevTotals.requests),
  };
}

function buildTodaySummary(allRecords: readonly UnifiedUsageRecord[], tz: string, query: NormalizedDashboardQuery): UsageTodaySummary {
  const todayDay = toBuckets(query.nowMs, tz).localDay;
  const todayRecords = allRecords.filter(
    (rec) => rec.localDay === todayDay && matchesScopeFilter(rec, query.scope, query.selectedProjectId) && matchesSecondaryFilters(rec, query.secondaryFilters),
  );
  const totals = aggregateTotals(todayRecords);
  return {
    day: todayDay,
    requests: totals.requests,
    totalTokens: totals.totalTokens,
    apiEquivUsd: totals.apiEquivUsd,
    meteredSpendUsd: totals.meteredSpendUsd,
  };
}

function findFirstLocalDay(records: readonly UnifiedUsageRecord[]): string | null {
  let minDay: string | null = null;
  for (const rec of records) {
    if (!minDay || rec.localDay < minDay) minDay = rec.localDay;
  }
  return minDay;
}

@Injectable()
export class QueryUsageDashboardUseCase {
  constructor(
    private readonly store: UsageStoreRepository,
    private readonly queryUsageQuotasUseCase: QueryUsageQuotasUseCase,
  ) {}

  async execute(input?: QueryUsageDashboardInput): Promise<UsageDashboardResponse> {
    const query = normalizeDashboardQuery(input);
    const [dataset, openRouterCatalog, syncRuns] = await Promise.all([
      this.queryUsageQuotasUseCase.loadUnifiedDataset(query.nowMs),
      this.store.getOpenRouterCatalogMeta(),
      this.loadSyncRuns(),
    ]);

    const tz = dataset.timezone;
    const { fromDay, toDay } = resolveDateRange({ range: query.range, from: query.from, to: query.to, tz, nowMs: query.nowMs });
    const rangeRecords = dataset.records.filter((rec) => (!fromDay || rec.localDay >= fromDay) && (!toDay || rec.localDay <= toDay));
    const projectCandidateRecords = rangeRecords.filter((rec) => matchesSecondaryFilters(rec, query.secondaryFilters));
    const scopedRecords = projectCandidateRecords.filter((rec) => matchesScopeFilter(rec, query.scope, query.selectedProjectId));

    const effectiveFrom = fromDay ?? findFirstLocalDay(scopedRecords) ?? toDay;
    const rangeDays = countRangeDays(effectiveFrom, toDay);
    const totals = aggregateTotals(scopedRecords);
    const quotaReport = this.queryUsageQuotasUseCase.evaluateFromDataset(dataset, {
      range: query.range,
      from: query.from,
      to: query.to,
      scope: query.scope,
      selectedProjectId: query.selectedProjectId,
      secondaryFilters: query.secondaryFilters,
      scopedRecords,
      rangeDays,
      nowMs: query.nowMs,
    });

    return {
      totals,
      savings: quotaReport.savings,
      today: buildTodaySummary(dataset.records, tz, query),
      comparison: buildPeriodComparison(dataset.records, fromDay, toDay, totals, query),
      series: buildTimeSeries(scopedRecords, query.granularity, effectiveFrom, toDay),
      projects: buildProjectsBreakdown(projectCandidateRecords, dataset.projectIndex),
      providers: buildProvidersBreakdown(scopedRecords, dataset.engine),
      models: buildModelsList(scopedRecords, dataset.engine, 200),
      byBillingCategory: buildBillingCategoryBreakdown(scopedRecords),
      availableProviders: buildAvailableProviders(rangeRecords),
      quotas: { liveQuotas: quotaReport.liveQuotas, configuredQuotas: quotaReport.configuredQuotas },
      meta: {
        generatedAt: new Date(query.nowMs).toISOString(),
        timezone: tz,
        granularity: query.granularity,
        range: query.range,
        fromDay: effectiveFrom,
        toDay,
        rangeDays,
        scope: query.scope,
        selectedProjectId: query.selectedProjectId,
        deduplicatedAcpEvents: dataset.deduplicatedAcpEvents,
        enrichedAcpCalls: dataset.enrichedAcpCalls,
        openRouterCatalog,
        syncRuns,
        externalSyncEnabled: dataset.externalSyncEnabled,
        liveQuotasEnabled: dataset.liveQuotasEnabled,
      },
    };
  }

  private async loadSyncRuns(): Promise<UsageSyncRunView[]> {
    const rows = await this.store.listSyncRuns();
    return rows.map((row) => ({
      source: row.source,
      status: row.status,
      eventsUpserted: row.eventsUpserted,
      durationMs: row.durationMs,
      errorCode: row.errorCode ?? null,
      errorDetail: sanitizeOptionalUsageError(row.errorDetail),
      lastSyncAtMs: row.lastSyncAtMs,
    }));
  }
}
