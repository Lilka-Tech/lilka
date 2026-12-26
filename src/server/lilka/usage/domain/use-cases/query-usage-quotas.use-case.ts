import { Injectable } from '@nestjs/common';
import type { QuotaWindowSnapshot } from '../contracts/usage-quota-probe.port';
import type { UsageExternalEventEntity } from '../entities/usage-external-event.entity';
import type { UsageQuotaSnapshotEntity, UsageQuotaSnapshotStatus } from '../entities/usage-quota-snapshot.entity';
import type { UsageSubscriptionEntity, UsageSubscriptionPlanTier } from '../entities/usage-subscription.entity';
import { UsageBillingCategory } from '../enums/usage-billing-category.enum';
import { UsagePricingMethod } from '../enums/usage-pricing-method.enum';
import { UsageSourceKind } from '../enums/usage-source-kind.enum';
import { type RawAcpProviderRow, UsageStoreRepository } from '../repositories/usage-store.repository';
import { sanitizeOptionalUsageError } from '../services/usage-error-sanitizer.helper';
import { buildEnrichableLilkaCalls, type EnrichableLilkaCall, normalizeProviderKey } from '../services/usage-lilka-call.helper';
import { type UsagePricingEngineInstance, UsagePricingEngineService } from '../services/usage-pricing-engine.service';
import { type DedupExternalEvent, type ProjectPathIndex, UsageProjectMatcherService } from '../services/usage-project-matcher.service';
import {
  type ConfiguredQuotaProgress,
  type PeriodSavingsSummary,
  type QuotaWindowUsageMetrics,
  UsageSavingsCalculatorService,
} from '../services/usage-savings-calculator.service';
import {
  countRangeDays,
  daysInMonth,
  localDateParts,
  resolveCurrentQuotaWindow,
  resolveDateRange,
  toBuckets,
  type UsageDateRangePreset,
} from '../services/usage-time-bucket.helper';
import { ManageUsageCollectorSettingsUseCase } from './manage-usage-collector-settings.use-case';

export type UnifiedUsageRecord = {
  id: string;
  origin: 'lilka' | 'external';
  source: string;
  occurredAtMs: number;
  localDay: string;
  localWeek: string;
  localMonth: string;
  projectId: string | null;
  projectName: string;
  projectKind: 'lilka' | 'external' | 'unassigned';
  isHome: boolean;
  providerKey: string;
  providerId: string | null;
  providerName: string;
  subscriptionId: string | null;
  billingCategory: UsageBillingCategory;
  rawModel: string;
  resolvedModel: string | null;
  pricingMethod: UsagePricingMethod;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  cacheWrite1hTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  providerCredits: number;
  apiEquivUsd: number;
  directSpendUsd: number;
  tokenAccuracy: 'exact' | 'estimated';
  hasMeasuredTokens: boolean;
  hookCall: boolean;
  configuredPromptPerMillion?: number | null;
  configuredCompletionPerMillion?: number | null;
};

export type UsageSecondaryFilterCriteria = {
  origin?: 'all' | 'lilka' | 'external';
  source?: string | null;
  provider?: string | null;
  billingCategory?: UsageBillingCategory | null;
};

export type LoadedUsageDataset = {
  records: UnifiedUsageRecord[];
  subscriptions: UsageSubscriptionEntity[];
  liveSnapshots: UsageQuotaSnapshotEntity[];
  engine: UsagePricingEngineInstance;
  projectIndex: ProjectPathIndex;
  deduplicatedAcpEvents: number;
  enrichedAcpCalls: number;
  timezone: string;
  externalSyncEnabled: boolean;
  liveQuotasEnabled: boolean;
  enabledQuotaProbes: Record<string, boolean>;
};

export type QueryUsageQuotasInput = {
  range?: UsageDateRangePreset;
  from?: string | null;
  to?: string | null;
  projectId?: string | null;
  nowMs?: number;
};

export type LiveQuotaCardView = {
  provider: string;
  subscriptionId: string | null;
  subscriptionName: string | null;
  planTier: UsageSubscriptionPlanTier | null;
  companyFunded: boolean;
  status: UsageQuotaSnapshotStatus;
  planLabel: string | null;
  windows: QuotaWindowSnapshot[];
  errorCode: string | null;
  errorDetail: string | null;
  fetchedAtMs: number;
  retryAfterMs: number | null;
  projectSharePct: number | null;
};

export type ConfiguredQuotaCardView = ConfiguredQuotaProgress & {
  projectSharePct: number | null;
};

export type UsageQuotasResponse = {
  generatedAt: string;
  liveQuotas: LiveQuotaCardView[];
  configuredQuotas: ConfiguredQuotaCardView[];
  savings: PeriodSavingsSummary;
};

export type EvaluateDatasetQuotasOptions = {
  range?: UsageDateRangePreset;
  from?: string | null;
  to?: string | null;
  scope?: 'all' | 'lilka' | 'other' | 'project' | 'unassigned';
  selectedProjectId?: string | null;
  secondaryFilters?: UsageSecondaryFilterCriteria | null;
  scopedRecords?: readonly UnifiedUsageRecord[];
  rangeDays?: number;
  nowMs?: number;
};

type EnrichableExternalEvent = DedupExternalEvent & {
  entity: UsageExternalEventEntity;
};

const HIDDEN_UNAVAILABLE_ERROR_CODES = new Set<string>([
  'CURSOR_AUTH_MISSING',
  'KIRO_AUTH_MISSING',
  'AGY_NOT_FOUND',
  'OPENROUTER_KEY_MISSING',
  'READINESS_FILE_MISSING',
  'NO_REPORTED_QUOTAS',
  'CURSOR_AUTH_EXPIRED',
]);

const BILLING_CATEGORY_MAP: Readonly<Record<string, UsageBillingCategory>> = {
  metered: UsageBillingCategory.METERED,
  subscription: UsageBillingCategory.SUBSCRIPTION,
  enterprise: UsageBillingCategory.ENTERPRISE,
  free: UsageBillingCategory.FREE,
  local: UsageBillingCategory.LOCAL,
};

function round1(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 10) / 10;
}

export function mapStringToBillingCategory(value: string | null | undefined): UsageBillingCategory {
  const key = (value ?? '').trim().toLowerCase();
  return BILLING_CATEGORY_MAP[key] ?? UsageBillingCategory.UNKNOWN;
}

function resolveSubscriptionBillingCategory(sub: UsageSubscriptionEntity): UsageBillingCategory {
  if (sub.companyFunded) return UsageBillingCategory.ENTERPRISE;
  return mapStringToBillingCategory(sub.planTier);
}

function matchSubscriptionForLilkaCall(
  subscriptions: readonly UsageSubscriptionEntity[],
  providerId: string | null,
  acpProviderId: string | null,
  providerKey: string,
  credentialId?: string | null,
): UsageSubscriptionEntity | null {
  const active = subscriptions.filter((sub) => sub.active);
  if (credentialId) {
    const byOAuth = active.find((sub) => sub.linkedOAuthConnectionId === credentialId);
    if (byOAuth) return byOAuth;
  }
  if (providerId) {
    const byProvider = active.find((sub) => sub.linkedProviderId === providerId && !sub.linkedOAuthConnectionId);
    if (byProvider) return byProvider;
  }
  if (acpProviderId) {
    const byAcp = active.find((sub) => sub.linkedAcpProviderId === acpProviderId);
    if (byAcp) return byAcp;
  }
  const lowerKey = providerKey.toLowerCase();
  return (
    active.find(
      (sub) =>
        !sub.linkedOAuthConnectionId &&
        (sub.providerKey.toLowerCase() === lowerKey || (sub.externalSources ?? []).some((src) => src.toLowerCase() === lowerKey)),
    ) ?? null
  );
}

function matchSubscriptionForExternalEvent(
  subscriptions: readonly UsageSubscriptionEntity[],
  source: string,
  subProvider: string | null,
): UsageSubscriptionEntity | null {
  const active = subscriptions.filter((sub) => sub.active);
  const lowerSource = source.toLowerCase();
  const byExternalSource = active.find((sub) => (sub.externalSources ?? []).some((src) => src.toLowerCase() === lowerSource));
  if (byExternalSource) return byExternalSource;

  const bySourceKey = active.find((sub) => sub.providerKey.toLowerCase() === lowerSource);
  if (bySourceKey) return bySourceKey;

  const lowerSub = subProvider?.toLowerCase() ?? null;
  return lowerSub ? (active.find((sub) => sub.providerKey.toLowerCase() === lowerSub) ?? null) : null;
}

function matchSubscriptionForLiveQuota(subscriptions: readonly UsageSubscriptionEntity[], provider: string): UsageSubscriptionEntity | null {
  const lowerProvider = provider.toLowerCase();
  const matching = subscriptions.filter(
    (sub) => sub.active && (sub.providerKey.toLowerCase() === lowerProvider || (sub.externalSources ?? []).some((src) => src.toLowerCase() === lowerProvider)),
  );
  if (matching.length === 0) return null;
  return matching.find((sub) => sub.liveQuotaEnabled) ?? matching[0];
}

function parseWindowsJson(raw: string | null | undefined): QuotaWindowSnapshot[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QuotaWindowSnapshot[]) : [];
  } catch {
    return [];
  }
}

function computeSharePct(part: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  return round1((Math.max(0, part) / total) * 100);
}

export function recordMatchesSubscription(record: UnifiedUsageRecord, sub: UsageSubscriptionEntity): boolean {
  if (record.subscriptionId) return record.subscriptionId === sub.id;
  if (sub.linkedProviderId && record.providerId === sub.linkedProviderId) return true;
  if (record.providerKey.toLowerCase() === sub.providerKey.toLowerCase()) return true;
  return (sub.externalSources ?? []).some((src) => src.toLowerCase() === record.source.toLowerCase());
}

function recordMatchesLiveQuotaProvider(record: UnifiedUsageRecord, provider: string, matchedSub: UsageSubscriptionEntity | null): boolean {
  if (matchedSub) return recordMatchesSubscription(record, matchedSub);
  const lowerProvider = provider.toLowerCase();
  return record.source.toLowerCase() === lowerProvider || record.providerKey.toLowerCase() === lowerProvider;
}

function accumulateWindowMetrics(records: readonly UnifiedUsageRecord[], startMs: number, endMs: number): QuotaWindowUsageMetrics {
  let apiEquivUsd = 0;
  let totalTokens = 0;
  let providerCredits = 0;
  let requests = 0;
  let oldestEventInWindowMs: number | null = null;

  for (const rec of records) {
    if (rec.occurredAtMs < startMs || rec.occurredAtMs > endMs) continue;
    apiEquivUsd += rec.apiEquivUsd;
    totalTokens += rec.totalTokens;
    providerCredits += rec.providerCredits;
    requests += 1;
    if (oldestEventInWindowMs === null || rec.occurredAtMs < oldestEventInWindowMs) {
      oldestEventInWindowMs = rec.occurredAtMs;
    }
  }

  return { apiEquivUsd, totalTokens, providerCredits, requests, oldestEventInWindowMs };
}

function metricValueForLimitType(limitType: string, metrics: QuotaWindowUsageMetrics): number {
  switch (limitType) {
    case 'usd_equiv':
      return metrics.apiEquivUsd;
    case 'tokens':
      return metrics.totalTokens;
    case 'credits':
      return metrics.providerCredits;
    case 'requests':
      return metrics.requests;
    default:
      return metrics.apiEquivUsd > 0 ? metrics.apiEquivUsd : metrics.totalTokens;
  }
}

function mapPricingMethod(value: string | null | undefined): UsagePricingMethod {
  const valid = Object.values(UsagePricingMethod) as string[];
  return value && valid.includes(value) ? (value as UsagePricingMethod) : UsagePricingMethod.UNPRICED;
}

function findFirstLocalDay(records: readonly UnifiedUsageRecord[]): string | null {
  let earliest: string | null = null;
  for (const rec of records) {
    if (!earliest || rec.localDay < earliest) earliest = rec.localDay;
  }
  return earliest;
}

function resolveBillingMonthDays(options: EvaluateDatasetQuotasOptions, tz: string, nowMs: number): number {
  const isMonthPreset = (options.range ?? '30d') === 'month' && !(options.from && options.to);
  if (!isMonthPreset) return 30;
  const parts = localDateParts(nowMs, tz);
  return daysInMonth(parts.year, parts.month);
}

function filterRecordsByScope(
  records: readonly UnifiedUsageRecord[],
  scope: 'all' | 'lilka' | 'other' | 'project' | 'unassigned',
  selectedProjectId: string | null,
): UnifiedUsageRecord[] {
  if (scope === 'all') return [...records];
  if (scope === 'lilka') return records.filter((rec) => rec.origin === 'lilka' || rec.projectKind === 'lilka');
  if (scope === 'other') return records.filter((rec) => rec.origin !== 'lilka' && rec.projectKind !== 'lilka');
  if (scope === 'unassigned') return records.filter((rec) => rec.projectId === null);
  return selectedProjectId ? records.filter((rec) => rec.projectId === selectedProjectId) : [];
}

function subscriptionMatchesProviderFilter(sub: UsageSubscriptionEntity, filter: string): boolean {
  const category = resolveSubscriptionBillingCategory(sub);
  if (filter === `sub:${sub.id}`) return true;
  if (filter === `${sub.providerKey}:${category}`) return true;
  return filter === sub.providerKey || filter === sub.linkedProviderId;
}

function subscriptionMatchesOrigin(hasLilkaLink: boolean, hasExternalSources: boolean, origin: string | undefined, usedInScope: boolean): boolean {
  if (origin === 'lilka') return hasLilkaLink || usedInScope;
  if (origin === 'external') return hasExternalSources || usedInScope;
  return true;
}

function subscriptionMatchesSource(
  sub: UsageSubscriptionEntity,
  sources: readonly string[],
  hasLilkaLink: boolean,
  sourceFilter: string | null | undefined,
  usedInScope: boolean,
): boolean {
  if (!sourceFilter) return true;
  const target = sourceFilter.toLowerCase();
  if (target === UsageSourceKind.LILKA) return hasLilkaLink || usedInScope;
  return sources.includes(target) || sub.providerKey.toLowerCase() === target || usedInScope;
}

function subscriptionMatchesSourceOrOrigin(sub: UsageSubscriptionEntity, filters: UsageSecondaryFilterCriteria, usedInScope: boolean): boolean {
  const sources = (sub.externalSources ?? []).map((src) => src.toLowerCase());
  const hasLilkaLink = Boolean(sub.linkedProviderId || sub.linkedAcpProviderId || sub.linkedOAuthConnectionId);
  if (!subscriptionMatchesOrigin(hasLilkaLink, sources.length > 0, filters.origin, usedInScope)) return false;
  return subscriptionMatchesSource(sub, sources, hasLilkaLink, filters.source, usedInScope);
}

function subscriptionMatchesSecondaryFilters(
  sub: UsageSubscriptionEntity,
  filters: UsageSecondaryFilterCriteria | null | undefined,
  usedInScope: boolean,
): boolean {
  if (!filters) return true;
  if (filters.billingCategory && resolveSubscriptionBillingCategory(sub) !== filters.billingCategory) return false;
  if (filters.provider && !subscriptionMatchesProviderFilter(sub, filters.provider)) return false;
  return subscriptionMatchesSourceOrOrigin(sub, filters, usedInScope);
}

function buildUsageBySubscriptionMap(records: readonly UnifiedUsageRecord[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const rec of records) {
    if (!rec.subscriptionId) continue;
    map.set(rec.subscriptionId, (map.get(rec.subscriptionId) ?? 0) + rec.apiEquivUsd);
  }
  return map;
}

function shouldHideLiveQuotaSnapshot(
  snapshot: UsageQuotaSnapshotEntity,
  enabledQuotaProbes: Readonly<Record<string, boolean>>,
  matchedSub: UsageSubscriptionEntity | null,
): boolean {
  if (enabledQuotaProbes[snapshot.provider] === false) return true;
  if (matchedSub && matchedSub.liveQuotaEnabled === false) return true;
  if (snapshot.status !== 'unavailable') return false;
  const isMissingToolOrAuth = Boolean(snapshot.errorCode && HIDDEN_UNAVAILABLE_ERROR_CODES.has(snapshot.errorCode));
  return isMissingToolOrAuth && !(matchedSub?.liveQuotaEnabled === true);
}

function computeLiveQuotaProjectShare(
  periodAllRecords: readonly UnifiedUsageRecord[],
  provider: string,
  matchedSub: UsageSubscriptionEntity | null,
  selectedProjectId: string | null,
): number | null {
  if (!selectedProjectId) return null;
  const matchingPeriod = periodAllRecords.filter((rec) => recordMatchesLiveQuotaProvider(rec, provider, matchedSub));
  const projectRecords = matchingPeriod.filter((rec) => rec.projectId === selectedProjectId);
  const totalUsd = matchingPeriod.reduce((sum, rec) => sum + rec.apiEquivUsd, 0);
  if (totalUsd > 0) {
    return computeSharePct(
      projectRecords.reduce((sum, rec) => sum + rec.apiEquivUsd, 0),
      totalUsd,
    );
  }
  const totalTokens = matchingPeriod.reduce((sum, rec) => sum + rec.totalTokens, 0);
  return computeSharePct(
    projectRecords.reduce((sum, rec) => sum + rec.totalTokens, 0),
    totalTokens,
  );
}

function resolveExternalProjectBinding(
  entity: UsageExternalEventEntity,
  projectIndex: ProjectPathIndex,
  projectMatcher: UsageProjectMatcherService,
): { projectId: string | null; projectName: string; projectKind: 'lilka' | 'external' | 'unassigned'; isHome: boolean } {
  if (entity.cwd) {
    const rematched = projectMatcher.matchCwd(entity.cwd, projectIndex, entity.projectName);
    return { projectId: rematched.projectId, projectName: rematched.projectName, projectKind: rematched.kind, isHome: rematched.isHome };
  }

  const projectId = entity.projectId ?? null;
  if (!projectId) {
    return { projectId: null, projectName: entity.projectName ?? 'Unassigned', projectKind: 'unassigned', isHome: false };
  }
  if (projectId.startsWith('external:')) {
    return { projectId, projectName: entity.projectName ?? 'Unassigned', projectKind: 'external', isHome: false };
  }
  const known = projectIndex.byId.get(projectId);
  if (known) {
    return { projectId, projectName: known.name, projectKind: 'lilka', isHome: known.isHome };
  }
  return { projectId, projectName: entity.projectName ?? 'Unassigned', projectKind: 'lilka', isHome: false };
}

function resolveExternalPricing(
  entity: UsageExternalEventEntity,
  billingCategory: UsageBillingCategory,
  engine: UsagePricingEngineInstance,
): { resolvedModel: string | null; pricingMethod: UsagePricingMethod; apiEquivUsd: number } {
  const initialMethod = mapPricingMethod(entity.pricingMethod);
  const initialUsd = Number.isFinite(entity.apiEquivUsd) && entity.apiEquivUsd >= 0 ? entity.apiEquivUsd : 0;
  if (initialMethod !== UsagePricingMethod.UNPRICED || initialUsd > 0) {
    return { resolvedModel: entity.resolvedModel ?? null, pricingMethod: initialMethod, apiEquivUsd: initialUsd };
  }

  return engine.priceEvent({
    source: entity.source,
    rawModel: entity.rawModel,
    billingCategory,
    providerCostUsd: entity.providerCostUsd ?? null,
    inputTokens: entity.inputTokens,
    outputTokens: entity.outputTokens,
    cacheReadTokens: entity.cacheReadTokens,
    cacheWriteTokens: entity.cacheWriteTokens,
    cacheWrite1hTokens: entity.cacheWrite1hTokens,
    reasoningTokens: entity.reasoningTokens,
    reasoningIncludedInOutput: entity.reasoningIncludedInOutput,
  });
}

function toDedupExternalEvent(entity: UsageExternalEventEntity): EnrichableExternalEvent {
  return {
    id: entity.id,
    source: entity.source,
    sessionId: entity.sessionId ?? null,
    cwd: entity.cwd ?? null,
    occurredAtMs: entity.occurredAtMs,
    rawModel: entity.rawModel,
    inputTokens: entity.inputTokens,
    outputTokens: entity.outputTokens,
    cacheReadTokens: entity.cacheReadTokens,
    cacheWriteTokens: entity.cacheWriteTokens,
    cacheWrite1hTokens: entity.cacheWrite1hTokens,
    reasoningTokens: entity.reasoningTokens,
    reasoningIncludedInOutput: entity.reasoningIncludedInOutput,
    totalTokens: entity.totalTokens,
    providerCredits: entity.providerCredits ?? null,
    tokenAccuracy: entity.tokenAccuracy,
    entity,
  };
}

@Injectable()
export class QueryUsageQuotasUseCase {
  constructor(
    private readonly store: UsageStoreRepository,
    private readonly savingsCalculator: UsageSavingsCalculatorService,
    private readonly pricingEngine: UsagePricingEngineService,
    private readonly projectMatcher: UsageProjectMatcherService,
    private readonly collectorSettings: ManageUsageCollectorSettingsUseCase,
  ) {}

  async execute(input?: QueryUsageQuotasInput): Promise<UsageQuotasResponse> {
    const opts = input ?? {};
    const nowMs = opts.nowMs ?? Date.now();
    const dataset = await this.loadUnifiedDataset(nowMs);
    const projectId = opts.projectId ?? null;
    return this.evaluateFromDataset(dataset, {
      range: opts.range ?? '30d',
      from: opts.from ?? null,
      to: opts.to ?? null,
      scope: projectId ? 'project' : 'all',
      selectedProjectId: projectId,
      nowMs,
    });
  }

  evaluateFromDataset(dataset: LoadedUsageDataset, options: EvaluateDatasetQuotasOptions): UsageQuotasResponse {
    const nowMs = options.nowMs ?? Date.now();
    const tz = dataset.timezone;
    const { fromDay, toDay } = resolveDateRange({ range: options.range ?? '30d', from: options.from ?? null, to: options.to ?? null, tz, nowMs });

    const periodAllRecords = filterRecordsByDateRange(dataset.records, fromDay, toDay);
    const { selectedProjectId, effectiveScope } = resolveEvaluationScope(options);
    const savingsRecords = options.scopedRecords ?? filterRecordsByScope(periodAllRecords, effectiveScope, selectedProjectId);
    const rangeDays = resolveEffectiveRangeDays(fromDay, toDay, savingsRecords, options.rangeDays);

    const savings = this.computePeriodSavings({
      records: savingsRecords,
      periodAllRecords,
      subscriptions: dataset.subscriptions,
      rangeDays,
      billingMonthDays: resolveBillingMonthDays(options, tz, nowMs),
      scope: effectiveScope,
      secondaryFilters: options.secondaryFilters ?? null,
    });

    const configuredQuotas = this.evaluateConfiguredQuotas(dataset, selectedProjectId, nowMs, tz);
    const liveQuotas = this.evaluateLiveQuotas(dataset, periodAllRecords, selectedProjectId);

    return { generatedAt: new Date(nowMs).toISOString(), liveQuotas, configuredQuotas, savings };
  }

  async loadUnifiedDataset(nowMs = Date.now()): Promise<LoadedUsageDataset> {
    const [settings, subscriptions, liveSnapshots, engine, projects, acpRows, externalEntities, rawLilkaRows] = await Promise.all([
      this.collectorSettings.get(),
      this.store.listSubscriptions(),
      this.store.listQuotaSnapshots(),
      this.pricingEngine.loadEngine(this.store),
      this.store.listMatchableProjects(),
      this.store.listAcpProviderRows(),
      this.store.listExternalEvents(),
      this.store.listLilkaModelCallRows(),
    ]);

    const tz = settings.effectiveTimezone;
    const projectIndex = this.projectMatcher.buildProjectIndex(projects);
    const acpProvidersById = new Map<string, RawAcpProviderRow>(acpRows.map((row) => [row.id, row]));
    const rawLilkaCalls = buildEnrichableLilkaCalls(rawLilkaRows, acpProvidersById, tz, nowMs);
    const dedupExternalInputs = externalEntities.map(toDedupExternalEvent);

    const dedupResult = this.projectMatcher.deduplicateAndEnrich(rawLilkaCalls, dedupExternalInputs, projectIndex);
    const records: UnifiedUsageRecord[] = [
      ...dedupResult.lilkaCalls.map((call) => this.finalizeLilkaRecord(call, subscriptions, engine)),
      ...dedupResult.externalEvents.map((wrapper) => this.finalizeExternalRecord(wrapper.entity, subscriptions, projectIndex, engine, tz)),
    ];

    return {
      records,
      subscriptions,
      liveSnapshots,
      engine,
      projectIndex,
      deduplicatedAcpEvents: dedupResult.deduplicatedCount,
      enrichedAcpCalls: dedupResult.enrichedCount,
      timezone: tz,
      externalSyncEnabled: settings.externalSyncEnabled,
      liveQuotasEnabled: settings.liveQuotasEnabled,
      enabledQuotaProbes: settings.enabledQuotaProbes,
    };
  }

  private evaluateConfiguredQuotas(dataset: LoadedUsageDataset, selectedProjectId: string | null, nowMs: number, tz: string): ConfiguredQuotaCardView[] {
    const configuredQuotas: ConfiguredQuotaCardView[] = [];
    for (const sub of dataset.subscriptions) {
      const card = this.buildConfiguredQuotaCard(sub, dataset.records, selectedProjectId, nowMs, tz);
      if (card) configuredQuotas.push(card);
    }
    return configuredQuotas;
  }

  private buildConfiguredQuotaCard(
    sub: UsageSubscriptionEntity,
    records: readonly UnifiedUsageRecord[],
    selectedProjectId: string | null,
    nowMs: number,
    tz: string,
  ): ConfiguredQuotaCardView | null {
    if (!sub.active || sub.quotaLimitType === 'none' || !sub.quotaLimitValue || sub.quotaLimitValue <= 0) return null;

    const windowBounds = resolveCurrentQuotaWindow(sub.quotaWindow, sub.renewalDayOfMonth, nowMs, tz);
    const matchingAll = records.filter((rec) => recordMatchesSubscription(rec, sub));
    const allWindowUsage = accumulateWindowMetrics(matchingAll, windowBounds.startMs, windowBounds.endMs);
    const progress = this.savingsCalculator.calculateConfiguredQuotaProgress(sub, allWindowUsage, nowMs, tz);
    if (!progress) return null;

    let projectSharePct: number | null = null;
    if (selectedProjectId) {
      const projectWindowUsage = accumulateWindowMetrics(
        matchingAll.filter((rec) => rec.projectId === selectedProjectId),
        windowBounds.startMs,
        windowBounds.endMs,
      );
      projectSharePct = computeSharePct(
        metricValueForLimitType(sub.quotaLimitType, projectWindowUsage),
        metricValueForLimitType(sub.quotaLimitType, allWindowUsage),
      );
    }

    return { ...progress, projectSharePct };
  }

  private evaluateLiveQuotas(
    dataset: LoadedUsageDataset,
    periodAllRecords: readonly UnifiedUsageRecord[],
    selectedProjectId: string | null,
  ): LiveQuotaCardView[] {
    if (!dataset.liveQuotasEnabled) return [];

    const cards: LiveQuotaCardView[] = [];
    for (const snapshot of dataset.liveSnapshots) {
      const matchedSub = matchSubscriptionForLiveQuota(dataset.subscriptions, snapshot.provider);
      if (shouldHideLiveQuotaSnapshot(snapshot, dataset.enabledQuotaProbes, matchedSub)) continue;
      cards.push(buildLiveQuotaCard(snapshot, matchedSub, periodAllRecords, selectedProjectId));
    }

    return cards.sort((left, right) => left.provider.localeCompare(right.provider));
  }

  private computePeriodSavings(params: {
    records: readonly UnifiedUsageRecord[];
    periodAllRecords: readonly UnifiedUsageRecord[];
    subscriptions: readonly UsageSubscriptionEntity[];
    rangeDays: number;
    billingMonthDays: number;
    scope: 'all' | 'lilka' | 'other' | 'project' | 'unassigned';
    secondaryFilters: UsageSecondaryFilterCriteria | null;
  }): PeriodSavingsSummary {
    const usageBySubId = new Map<string, number>();
    let meteredSpendUsd = 0;
    let unlinkedSubscriptionApiEquivUsd = 0;
    let unlinkedEnterpriseApiEquivUsd = 0;
    let freeApiEquivUsd = 0;
    let totalApiEquivUsd = 0;

    for (const rec of params.records) {
      if (rec.billingCategory !== UsageBillingCategory.LOCAL) {
        totalApiEquivUsd += rec.apiEquivUsd;
      }
      if (rec.billingCategory === UsageBillingCategory.METERED) meteredSpendUsd += rec.directSpendUsd;
      else if (rec.billingCategory === UsageBillingCategory.FREE) freeApiEquivUsd += rec.apiEquivUsd;

      if (rec.subscriptionId) {
        usageBySubId.set(rec.subscriptionId, (usageBySubId.get(rec.subscriptionId) ?? 0) + rec.apiEquivUsd);
      } else if (rec.billingCategory === UsageBillingCategory.SUBSCRIPTION) {
        unlinkedSubscriptionApiEquivUsd += rec.apiEquivUsd;
      } else if (rec.billingCategory === UsageBillingCategory.ENTERPRISE) {
        unlinkedEnterpriseApiEquivUsd += rec.apiEquivUsd;
      }
    }

    const { filteredSubscriptions, costAllocationBySubscriptionId } = resolveScopedSubscriptions({
      subscriptions: params.subscriptions,
      scopedUsageBySubId: usageBySubId,
      periodAllRecords: params.periodAllRecords,
      scope: params.scope,
      secondaryFilters: params.secondaryFilters,
    });

    return this.savingsCalculator.calculatePeriodSavings({
      rangeDays: params.rangeDays,
      billingMonthDays: params.billingMonthDays,
      subscriptions: filteredSubscriptions,
      usageApiEquivBySubscriptionId: usageBySubId,
      costAllocationBySubscriptionId,
      meteredSpendUsd,
      unlinkedSubscriptionApiEquivUsd,
      unlinkedEnterpriseApiEquivUsd,
      freeApiEquivUsd,
      totalApiEquivUsd,
    });
  }

  private finalizeLilkaRecord(
    call: EnrichableLilkaCall,
    subscriptions: readonly UsageSubscriptionEntity[],
    engine: UsagePricingEngineInstance,
  ): UnifiedUsageRecord {
    const effectiveProviderKey = call.providerKey === 'acp' && call.enrichedFromSource ? call.enrichedFromSource : call.providerKey;
    const matchedSub = matchSubscriptionForLilkaCall(subscriptions, call.providerId, call.acpProviderId, effectiveProviderKey, call.credentialId);
    const billingCategory = matchedSub ? resolveSubscriptionBillingCategory(matchedSub) : mapStringToBillingCategory(call.billingMode);
    const priced = priceLilkaCallRecord(call, billingCategory, engine);

    return buildLilkaUnifiedRecord(call, effectiveProviderKey, matchedSub, billingCategory, priced);
  }

  private finalizeExternalRecord(
    entity: UsageExternalEventEntity,
    subscriptions: readonly UsageSubscriptionEntity[],
    projectIndex: ProjectPathIndex,
    engine: UsagePricingEngineInstance,
    tz: string,
  ): UnifiedUsageRecord {
    const matchedSub = matchSubscriptionForExternalEvent(subscriptions, entity.source, entity.subProvider ?? null);
    const billingCategory = matchedSub ? resolveSubscriptionBillingCategory(matchedSub) : mapStringToBillingCategory(entity.defaultBillingMode);
    const project = resolveExternalProjectBinding(entity, projectIndex, this.projectMatcher);
    const buckets = toBuckets(entity.occurredAtMs, tz);
    const priced = resolveExternalPricing(entity, billingCategory, engine);

    return buildExternalUnifiedRecord(entity, matchedSub, billingCategory, project, buckets, priced);
  }
}

function resolveEvaluationScope(options: EvaluateDatasetQuotasOptions): {
  selectedProjectId: string | null;
  effectiveScope: 'all' | 'lilka' | 'other' | 'project' | 'unassigned';
} {
  const selectedProjectId = options.selectedProjectId ?? null;
  const effectiveScope = options.scope ?? (selectedProjectId ? 'project' : 'all');
  return { selectedProjectId, effectiveScope };
}

function filterRecordsByDateRange(records: readonly UnifiedUsageRecord[], fromDay: string | null, toDay: string): UnifiedUsageRecord[] {
  return records.filter((rec) => (!fromDay || rec.localDay >= fromDay) && (!toDay || rec.localDay <= toDay));
}

function resolveEffectiveRangeDays(
  fromDay: string | null,
  toDay: string,
  savingsRecords: readonly UnifiedUsageRecord[],
  explicitRangeDays: number | undefined,
): number {
  if (explicitRangeDays !== undefined) return explicitRangeDays;
  const effectiveFrom = fromDay ?? findFirstLocalDay(savingsRecords) ?? toDay;
  return countRangeDays(effectiveFrom, toDay);
}

function buildLiveQuotaCard(
  snapshot: UsageQuotaSnapshotEntity,
  matchedSub: UsageSubscriptionEntity | null,
  periodAllRecords: readonly UnifiedUsageRecord[],
  selectedProjectId: string | null,
): LiveQuotaCardView {
  const subMeta = matchedSub
    ? {
        subscriptionId: matchedSub.id,
        subscriptionName: matchedSub.name,
        planTier: matchedSub.planTier,
        companyFunded: matchedSub.companyFunded,
      }
    : { subscriptionId: null, subscriptionName: null, planTier: null, companyFunded: false };

  return {
    provider: snapshot.provider,
    ...subMeta,
    status: snapshot.status,
    planLabel: snapshot.planLabel ?? null,
    windows: parseWindowsJson(snapshot.windowsJson),
    errorCode: snapshot.errorCode ?? null,
    errorDetail: sanitizeOptionalUsageError(snapshot.errorDetail),
    fetchedAtMs: snapshot.fetchedAtMs,
    retryAfterMs: snapshot.retryAfterMs ?? null,
    projectSharePct: computeLiveQuotaProjectShare(periodAllRecords, snapshot.provider, matchedSub, selectedProjectId),
  };
}

function priceLilkaCallRecord(call: EnrichableLilkaCall, billingCategory: UsageBillingCategory, engine: UsagePricingEngineInstance) {
  const hasRates = call.pricePerMTokensIn != null && call.pricePerMTokensOut != null;
  const configuredPricing = hasRates
    ? {
        pricePerMTokensIn: call.pricePerMTokensIn,
        pricePerMTokensOut: call.pricePerMTokensOut,
        pricePerMTokensCachedIn: call.pricePerMTokensCachedIn,
      }
    : null;

  return engine.priceEvent({
    source: call.enrichedFromSource ?? UsageSourceKind.LILKA,
    rawModel: call.rawModel,
    openRouterId: call.openRouterId,
    billingCategory,
    recordedCostUsd: call.recordedCostUsd,
    configuredPricing,
    inputTokens: call.inputTokens,
    outputTokens: call.outputTokens,
    cacheReadTokens: call.cacheReadTokens,
    cacheWriteTokens: call.cacheWriteTokens,
    cacheWrite1hTokens: call.cacheWrite1hTokens,
    reasoningTokens: call.reasoningTokens,
    reasoningIncludedInOutput: call.reasoningIncludedInOutput ?? true,
    cacheReadIncludedInInput: false,
  });
}

function buildLilkaUnifiedRecord(
  call: EnrichableLilkaCall,
  effectiveProviderKey: string,
  matchedSub: UsageSubscriptionEntity | null,
  billingCategory: UsageBillingCategory,
  priced: { resolvedModel: string | null; pricingMethod: UsagePricingMethod; apiEquivUsd: number },
): UnifiedUsageRecord {
  const providerMeta = matchedSub
    ? { providerKey: matchedSub.providerKey, providerName: matchedSub.name, subscriptionId: matchedSub.id }
    : { providerKey: effectiveProviderKey, providerName: call.providerName, subscriptionId: null };

  return {
    id: call.id,
    origin: 'lilka',
    source: UsageSourceKind.LILKA,
    occurredAtMs: call.occurredAtMs,
    localDay: call.localDay,
    localWeek: call.localWeek,
    localMonth: call.localMonth,
    projectId: call.projectId,
    projectName: call.projectName,
    projectKind: call.projectId ? 'lilka' : 'unassigned',
    isHome: call.isHome,
    ...providerMeta,
    providerId: call.providerId,
    billingCategory,
    rawModel: call.rawModel,
    resolvedModel: priced.resolvedModel,
    pricingMethod: priced.pricingMethod,
    inputTokens: call.inputTokens,
    outputTokens: call.outputTokens,
    cacheReadTokens: call.cacheReadTokens,
    cacheWriteTokens: call.cacheWriteTokens,
    cacheWrite1hTokens: call.cacheWrite1hTokens,
    reasoningTokens: call.reasoningTokens,
    totalTokens: call.totalTokens,
    providerCredits: call.providerCredits ?? 0,
    apiEquivUsd: priced.apiEquivUsd,
    directSpendUsd: billingCategory === UsageBillingCategory.METERED ? priced.apiEquivUsd : 0,
    tokenAccuracy: call.hasExactTokens ? 'exact' : 'estimated',
    hasMeasuredTokens: call.hasMeasuredTokens || Boolean(call.enrichedFromExternal),
    hookCall: call.hookCall,
    configuredPromptPerMillion: call.pricePerMTokensIn,
    configuredCompletionPerMillion: call.pricePerMTokensOut,
  };
}

function resolveExternalProviderMeta(entity: UsageExternalEventEntity, matchedSub: UsageSubscriptionEntity | null) {
  if (matchedSub) {
    return {
      providerKey: matchedSub.providerKey,
      providerId: matchedSub.linkedProviderId ?? null,
      providerName: matchedSub.name,
      subscriptionId: matchedSub.id,
    };
  }
  const defaultProviderName = entity.subProvider ? `${entity.source} (${entity.subProvider})` : entity.source;
  return {
    providerKey: normalizeProviderKey(entity.subProvider || entity.source),
    providerId: null,
    providerName: defaultProviderName,
    subscriptionId: null,
  };
}

function buildExternalUnifiedRecord(
  entity: UsageExternalEventEntity,
  matchedSub: UsageSubscriptionEntity | null,
  billingCategory: UsageBillingCategory,
  project: { projectId: string | null; projectName: string; projectKind: 'lilka' | 'external' | 'unassigned'; isHome: boolean },
  buckets: { localDay: string; localWeek: string; localMonth: string },
  priced: { resolvedModel: string | null; pricingMethod: UsagePricingMethod; apiEquivUsd: number },
): UnifiedUsageRecord {
  const meteredBase = entity.providerChargedUsd ?? entity.providerCostUsd ?? priced.apiEquivUsd;
  const directSpendUsd = billingCategory === UsageBillingCategory.METERED ? Math.max(0, meteredBase) : 0;

  return {
    id: entity.id,
    origin: 'external',
    source: entity.source,
    occurredAtMs: entity.occurredAtMs,
    ...buckets,
    ...project,
    ...resolveExternalProviderMeta(entity, matchedSub),
    billingCategory,
    rawModel: entity.rawModel,
    resolvedModel: priced.resolvedModel,
    pricingMethod: priced.pricingMethod,
    inputTokens: entity.inputTokens,
    outputTokens: entity.outputTokens,
    cacheReadTokens: entity.cacheReadTokens,
    cacheWriteTokens: entity.cacheWriteTokens,
    cacheWrite1hTokens: entity.cacheWrite1hTokens,
    reasoningTokens: entity.reasoningTokens,
    totalTokens: entity.totalTokens,
    providerCredits: entity.providerCredits ?? 0,
    apiEquivUsd: priced.apiEquivUsd,
    directSpendUsd,
    tokenAccuracy: entity.tokenAccuracy,
    hasMeasuredTokens: entity.totalTokens > 0 || entity.inputTokens > 0 || entity.outputTokens > 0,
    hookCall: false,
    configuredPromptPerMillion: null,
    configuredCompletionPerMillion: null,
  };
}

function resolveScopedSubscriptions(params: {
  subscriptions: readonly UsageSubscriptionEntity[];
  scopedUsageBySubId: ReadonlyMap<string, number>;
  periodAllRecords: readonly UnifiedUsageRecord[];
  scope: 'all' | 'lilka' | 'other' | 'project' | 'unassigned';
  secondaryFilters: UsageSecondaryFilterCriteria | null;
}): {
  filteredSubscriptions: UsageSubscriptionEntity[];
  costAllocationBySubscriptionId: Map<string, number> | undefined;
} {
  const matchedByFilters = params.subscriptions.filter((sub) =>
    subscriptionMatchesSecondaryFilters(sub, params.secondaryFilters, (params.scopedUsageBySubId.get(sub.id) ?? 0) > 0),
  );

  if (params.scope === 'all') {
    return { filteredSubscriptions: matchedByFilters, costAllocationBySubscriptionId: undefined };
  }

  const globalUsageBySubId = buildUsageBySubscriptionMap(params.periodAllRecords);
  const allocation = new Map<string, number>();
  const scopedSubs: UsageSubscriptionEntity[] = [];

  for (const sub of matchedByFilters) {
    const projectEquiv = params.scopedUsageBySubId.get(sub.id) ?? 0;
    const globalEquiv = globalUsageBySubId.get(sub.id) ?? 0;
    if (projectEquiv <= 0 || globalEquiv <= 0) continue;
    scopedSubs.push(sub);
    allocation.set(sub.id, Math.min(1, projectEquiv / globalEquiv));
  }

  return { filteredSubscriptions: scopedSubs, costAllocationBySubscriptionId: allocation };
}
