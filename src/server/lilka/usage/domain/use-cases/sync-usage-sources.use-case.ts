import { homedir } from 'node:os';
import { Injectable } from '@nestjs/common';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import { type CollectedExternalUsageEvent, type CollectorWatermark, UsageExternalCollectorPort } from '../contracts/usage-external-collector.port';
import { UsagePricingCatalogPort } from '../contracts/usage-pricing-catalog.port';
import { type LiveQuotaProbeSnapshot, type QuotaWindowSnapshot, UsageQuotaProbePort } from '../contracts/usage-quota-probe.port';
import type { UsageQuotaSnapshotEntity } from '../entities/usage-quota-snapshot.entity';
import type { UsageSubscriptionEntity } from '../entities/usage-subscription.entity';
import type { UsageSyncRunStatus } from '../entities/usage-sync-run.entity';
import type { LiveQuotaProvider, UsageSourceKind } from '../enums/usage-source-kind.enum';
import { UsageStoreRepository } from '../repositories/usage-store.repository';
import { sanitizeOptionalUsageError, sanitizeUsageErrorMessage } from '../services/usage-error-sanitizer.helper';
import { type UsagePricingEngineInstance, UsagePricingEngineService } from '../services/usage-pricing-engine.service';
import { type ProjectPathIndex, UsageProjectMatcherService } from '../services/usage-project-matcher.service';
import { toBuckets } from '../services/usage-time-bucket.helper';
import { ManageUsageAliasesUseCase } from './manage-usage-aliases.use-case';
import { isExternalUsageDisabledByEnv, ManageUsageCollectorSettingsUseCase } from './manage-usage-collector-settings.use-case';

export type SyncUsageSourcesInput = {
  force?: boolean;
  source?: string | null;
  quotasOnly?: boolean;
  skipQuotas?: boolean;
  nowMs?: number;
};

export type SyncPricingCatalogResult = {
  status: 'cached' | 'refreshed' | 'stale' | 'error';
  count: number;
  fetchedAtMs: number | null;
  error: string | null;
};

export type SyncSourceRunSummary = {
  source: string;
  status: UsageSyncRunStatus;
  eventsUpserted: number;
  filesScanned: number;
  durationMs: number;
  errorCode: string | null;
  errorDetail: string | null;
};

export type SyncQuotaProbeSummary = {
  provider: string;
  status: 'ok' | 'stale' | 'rate_limited' | 'unavailable';
  planLabel: string | null;
  windowsCount: number;
  errorCode: string | null;
  errorDetail: string | null;
  fetchedAtMs: number;
};

export type SyncUsageSourcesResult = {
  ok: boolean;
  quotasOnly: boolean;
  durationMs: number;
  pricing: SyncPricingCatalogResult | null;
  repricedCount: number;
  sources: SyncSourceRunSummary[];
  quotas: SyncQuotaProbeSummary[];
};

const OPENROUTER_PRICING_TTL_MS = 6 * 60 * 60 * 1000;
const UPSERT_BATCH_SIZE = 200;

function parseWindowsJson(raw: string | null | undefined): QuotaWindowSnapshot[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QuotaWindowSnapshot[]) : [];
  } catch {
    return [];
  }
}

function computeTotalTokens(event: CollectedExternalUsageEvent): number {
  if (typeof event.totalTokens === 'number' && Number.isFinite(event.totalTokens) && event.totalTokens >= 0) {
    return Math.round(event.totalTokens);
  }
  const reasoning = event.reasoningIncludedInOutput ? 0 : Math.max(0, event.reasoningTokens);
  return Math.round(
    Math.max(0, event.inputTokens) +
      Math.max(0, event.outputTokens) +
      Math.max(0, event.cacheReadTokens) +
      Math.max(0, event.cacheWriteTokens) +
      Math.max(0, event.cacheWrite1hTokens) +
      reasoning,
  );
}

function shouldSkipCatalogFetch(externalSyncEnabled: boolean, liveQuotasEnabled: boolean): boolean {
  if (isExternalUsageDisabledByEnv()) return true;
  return process.env.NODE_ENV === 'test' && !externalSyncEnabled && !liveQuotasEnabled;
}

function subscriptionMatchesQuotaProvider(sub: UsageSubscriptionEntity, lowerProvider: string): boolean {
  if (!sub.active) return false;
  if (sub.providerKey.toLowerCase() === lowerProvider) return true;
  return (sub.externalSources ?? []).some((src) => src.toLowerCase() === lowerProvider);
}

function isQuotaProbeDisabledBySubscription(provider: string, subscriptions: readonly UsageSubscriptionEntity[]): boolean {
  const lowerProvider = provider.toLowerCase();
  const matching = subscriptions.filter((sub) => subscriptionMatchesQuotaProvider(sub, lowerProvider));
  if (matching.length === 0) return false;
  return matching.every((sub) => sub.liveQuotaEnabled === false);
}

function buildPreviousSnapshotsMap(rows: readonly UsageQuotaSnapshotEntity[]): Map<string, LiveQuotaProbeSnapshot> {
  const map = new Map<string, LiveQuotaProbeSnapshot>();
  for (const row of rows) {
    map.set(row.provider, {
      provider: row.provider,
      status: row.status,
      planLabel: row.planLabel ?? '',
      windows: parseWindowsJson(row.windowsJson),
      errorCode: row.errorCode ?? null,
      errorDetail: sanitizeOptionalUsageError(row.errorDetail),
      fetchedAtMs: row.fetchedAtMs,
      retryAfterMs: row.retryAfterMs ?? null,
    });
  }
  return map;
}

function buildExternalEventRow(
  event: CollectedExternalUsageEvent,
  engine: UsagePricingEngineInstance,
  projectMatcher: UsageProjectMatcherService,
  projectIndex: ProjectPathIndex,
  tz: string,
  nowMs: number,
) {
  const buckets = toBuckets(event.occurredAtMs, tz);
  const matchedProject = projectMatcher.matchCwd(event.cwd, projectIndex, event.projectName);
  const priced = engine.priceEvent({
    source: event.source,
    rawModel: event.rawModel,
    billingCategory: event.defaultBillingMode,
    providerCostUsd: event.providerCostUsd ?? null,
    inputTokens: event.inputTokens,
    outputTokens: event.outputTokens,
    cacheReadTokens: event.cacheReadTokens,
    cacheWriteTokens: event.cacheWriteTokens,
    cacheWrite1hTokens: event.cacheWrite1hTokens,
    reasoningTokens: event.reasoningTokens,
    reasoningIncludedInOutput: event.reasoningIncludedInOutput,
  });

  return {
    eventKey: event.eventKey,
    source: event.source,
    subProvider: event.subProvider ?? null,
    defaultBillingMode: event.defaultBillingMode,
    occurredAtMs: event.occurredAtMs,
    localDay: buckets.localDay,
    localWeek: buckets.localWeek,
    localMonth: buckets.localMonth,
    sessionId: event.sessionId ?? null,
    cwd: event.cwd ?? null,
    projectId: matchedProject.projectId,
    projectName: matchedProject.projectName,
    rawModel: event.rawModel,
    resolvedModel: priced.resolvedModel,
    inputTokens: Math.max(0, Math.round(event.inputTokens)),
    outputTokens: Math.max(0, Math.round(event.outputTokens)),
    cacheReadTokens: Math.max(0, Math.round(event.cacheReadTokens)),
    cacheWriteTokens: Math.max(0, Math.round(event.cacheWriteTokens)),
    cacheWrite1hTokens: Math.max(0, Math.round(event.cacheWrite1hTokens)),
    reasoningTokens: Math.max(0, Math.round(event.reasoningTokens)),
    reasoningIncludedInOutput: Boolean(event.reasoningIncludedInOutput),
    totalTokens: computeTotalTokens(event),
    providerCredits: event.providerCredits ?? null,
    providerCostUsd: event.providerCostUsd ?? null,
    providerChargedUsd: event.providerChargedUsd ?? null,
    apiEquivUsd: priced.apiEquivUsd,
    tokenAccuracy: event.tokenAccuracy,
    pricingMethod: priced.pricingMethod,
    createdAtMs: nowMs,
  };
}

@Injectable()
export class SyncUsageSourcesUseCase {
  private activeFullSync: Promise<SyncUsageSourcesResult> | null = null;
  private activeQuotasSync: Promise<SyncUsageSourcesResult> | null = null;

  constructor(
    private readonly store: UsageStoreRepository,
    private readonly pricingCatalog: UsagePricingCatalogPort,
    private readonly externalCollector: UsageExternalCollectorPort,
    private readonly quotaProbe: UsageQuotaProbePort,
    private readonly pricingEngine: UsagePricingEngineService,
    private readonly projectMatcher: UsageProjectMatcherService,
    private readonly collectorSettings: ManageUsageCollectorSettingsUseCase,
    private readonly aliasesUseCase: ManageUsageAliasesUseCase,
  ) {}

  execute(options?: SyncUsageSourcesInput): Promise<SyncUsageSourcesResult> {
    const quotasOnly = Boolean(options?.quotasOnly);
    if (quotasOnly) {
      if (this.activeQuotasSync) return this.activeQuotasSync;
      const run = this.runSync(options);
      this.activeQuotasSync = run;
      return run.finally(() => {
        if (this.activeQuotasSync === run) this.activeQuotasSync = null;
      });
    }

    if (this.activeFullSync) return this.activeFullSync;
    const run = this.runSync(options);
    this.activeFullSync = run;
    return run.finally(() => {
      if (this.activeFullSync === run) this.activeFullSync = null;
    });
  }

  private async runSync(options?: SyncUsageSourcesInput): Promise<SyncUsageSourcesResult> {
    const opts = options ?? {};
    const startedAtMs = Date.now();
    const force = Boolean(opts.force);
    const quotasOnly = Boolean(opts.quotasOnly);
    const nowMs = opts.nowMs ?? Date.now();

    await this.aliasesUseCase.ensureDefaultsSeeded();
    if (isExternalUsageDisabledByEnv()) {
      return buildDisabledSyncResult(quotasOnly, startedAtMs);
    }

    const settings = await this.collectorSettings.get();
    const context = { startedAtMs, force, nowMs, homeDir: homedir(), lilkaDataDir: resolveLilkaDataDirectory(), sourceFilter: opts.source ?? null };

    if (quotasOnly) {
      return this.runQuotasOnlySync(context, settings);
    }

    return this.runFullSync({ ...context, skipQuotas: Boolean(opts.skipQuotas), settings });
  }

  private async runQuotasOnlySync(
    context: { startedAtMs: number; force: boolean; nowMs: number; homeDir: string; lilkaDataDir: string; sourceFilter: string | null },
    settings: Awaited<ReturnType<ManageUsageCollectorSettingsUseCase['get']>>,
  ): Promise<SyncUsageSourcesResult> {
    const quotas = settings.liveQuotasEnabled
      ? await this.syncQuotas({
          force: context.force,
          nowMs: context.nowMs,
          homeDir: context.homeDir,
          lilkaDataDir: context.lilkaDataDir,
          sourceFilter: context.sourceFilter,
          enabledQuotaProbes: settings.enabledQuotaProbes,
        })
      : [];
    return { ok: true, quotasOnly: true, durationMs: Date.now() - context.startedAtMs, pricing: null, repricedCount: 0, sources: [], quotas };
  }

  private async runFullSync(params: {
    startedAtMs: number;
    force: boolean;
    nowMs: number;
    homeDir: string;
    lilkaDataDir: string;
    sourceFilter: string | null;
    skipQuotas: boolean;
    settings: Awaited<ReturnType<ManageUsageCollectorSettingsUseCase['get']>>;
  }): Promise<SyncUsageSourcesResult> {
    const skipCatalog = shouldSkipCatalogFetch(params.settings.externalSyncEnabled, params.settings.liveQuotasEnabled);
    const pricing = skipCatalog ? null : await this.refreshOpenRouterCatalog(params.force, params.nowMs);
    const [engine, projects] = await Promise.all([this.pricingEngine.loadEngine(this.store), this.store.listMatchableProjects()]);
    const projectIndex = this.projectMatcher.buildProjectIndex(projects);

    const sources = params.settings.externalSyncEnabled
      ? await this.runExternalCollectors({
          force: params.force,
          nowMs: params.nowMs,
          homeDir: params.homeDir,
          tz: params.settings.effectiveTimezone,
          sourceFilter: params.sourceFilter,
          enabledSources: params.settings.enabledSources,
          engine,
          projectIndex,
        })
      : [];

    const repricedCount = pricing?.status === 'refreshed' ? await this.aliasesUseCase.repriceExternalEvents() : 0;
    const shouldSyncQuotas = !params.skipQuotas && params.settings.liveQuotasEnabled;
    const quotas = shouldSyncQuotas
      ? await this.syncQuotas({
          force: params.force,
          nowMs: params.nowMs,
          homeDir: params.homeDir,
          lilkaDataDir: params.lilkaDataDir,
          sourceFilter: params.sourceFilter,
          enabledQuotaProbes: params.settings.enabledQuotaProbes,
        })
      : [];

    return {
      ok: true,
      quotasOnly: false,
      durationMs: Date.now() - params.startedAtMs,
      pricing,
      repricedCount,
      sources,
      quotas,
    };
  }

  private async refreshOpenRouterCatalog(force: boolean, nowMs: number): Promise<SyncPricingCatalogResult> {
    const meta = await this.store.getOpenRouterCatalogMeta();
    if (isCatalogCacheFresh(meta, force, nowMs)) {
      return { status: 'cached', count: meta.modelCount, fetchedAtMs: meta.fetchedAtMs, error: null };
    }

    try {
      const result = await this.pricingCatalog.fetchCatalog();
      if (!result.ok || result.models.length === 0) {
        const error = result.ok ? 'EMPTY_CATALOG' : sanitizeUsageErrorMessage(result.error);
        return buildCatalogFallbackResult(meta, error);
      }

      const items = mapCatalogModelsForStorage(result.models, result.fetchedAtMs);
      await this.store.saveOpenRouterModelsBatch(items, UPSERT_BATCH_SIZE);
      return { status: 'refreshed', count: items.length, fetchedAtMs: result.fetchedAtMs, error: null };
    } catch (error) {
      return buildCatalogFallbackResult(meta, sanitizeUsageErrorMessage(error));
    }
  }

  private runExternalCollectors(params: {
    force: boolean;
    nowMs: number;
    homeDir: string;
    tz: string;
    sourceFilter: string | null;
    enabledSources: Record<string, boolean>;
    engine: UsagePricingEngineInstance;
    projectIndex: ProjectPathIndex;
  }): Promise<SyncSourceRunSummary[]> {
    const targetSources = this.externalCollector.listSupportedSources().filter((source) => {
      if (params.sourceFilter && source !== params.sourceFilter) return false;
      return params.enabledSources[source] !== false;
    });
    return Promise.all(targetSources.map((source) => this.collectSingleSource(source, params)));
  }

  private async collectSingleSource(
    source: UsageSourceKind,
    params: {
      force: boolean;
      nowMs: number;
      homeDir: string;
      tz: string;
      engine: UsagePricingEngineInstance;
      projectIndex: ProjectPathIndex;
    },
  ): Promise<SyncSourceRunSummary> {
    const t0 = Date.now();
    try {
      const watermarkMap = await this.loadSourceWatermarkMap(source);
      const result = await this.externalCollector.collect({
        source,
        force: params.force,
        nowMs: params.nowMs,
        homeDir: params.homeDir,
        getWatermark: (scope) => watermarkMap.get(scope) ?? null,
      });

      const eventsUpserted = await this.upsertCollectedEvents(result.events, params.engine, params.projectIndex, params.tz, params.nowMs);
      await this.persistSourceWatermarks(source, result.watermarks, params.nowMs);

      const durationMs = Date.now() - t0;
      const status: UsageSyncRunStatus = result.errorCode ? 'error' : result.skipped ? 'skipped' : 'ok';
      const errorDetail = sanitizeOptionalUsageError(result.errorDetail);
      await this.store.saveSyncRun({
        source,
        status,
        eventsUpserted,
        durationMs,
        errorCode: result.errorCode ?? null,
        errorDetail,
        lastSyncAtMs: params.nowMs,
      });

      return { source, status, eventsUpserted, filesScanned: result.filesScanned, durationMs, errorCode: result.errorCode ?? null, errorDetail };
    } catch (error) {
      return this.recordSourceSyncFailure(source, t0, params.nowMs, error);
    }
  }

  private async loadSourceWatermarkMap(source: UsageSourceKind): Promise<Map<string, CollectorWatermark>> {
    const existing = await this.store.listWatermarksBySource(source);
    const map = new Map<string, CollectorWatermark>();
    for (const wm of existing) {
      map.set(wm.scope, {
        source: wm.source,
        scope: wm.scope,
        mtimeMs: wm.mtimeMs ?? null,
        byteOffset: wm.byteOffset ?? null,
        cursorValue: wm.cursorValue ?? null,
      });
    }
    return map;
  }

  private async persistSourceWatermarks(
    source: UsageSourceKind,
    watermarks: ReadonlyArray<{ scope: string; mtimeMs?: number | null; byteOffset?: number | null; cursorValue?: string | null }>,
    nowMs: number,
  ): Promise<void> {
    if (watermarks.length === 0) return;
    await this.store.saveWatermarks(
      watermarks.map((wm) => ({
        source,
        scope: wm.scope,
        mtimeMs: wm.mtimeMs ?? null,
        byteOffset: wm.byteOffset ?? null,
        cursorValue: wm.cursorValue ?? null,
        updatedAtMs: nowMs,
      })),
    );
  }

  private async recordSourceSyncFailure(source: UsageSourceKind, t0: number, nowMs: number, error: unknown): Promise<SyncSourceRunSummary> {
    const durationMs = Date.now() - t0;
    const errorDetail = sanitizeUsageErrorMessage(error);
    await this.store.saveSyncRun({
      source,
      status: 'error',
      eventsUpserted: 0,
      durationMs,
      errorCode: 'COLLECTOR_ERROR',
      errorDetail,
      lastSyncAtMs: nowMs,
    });
    return { source, status: 'error', eventsUpserted: 0, filesScanned: 0, durationMs, errorCode: 'COLLECTOR_ERROR', errorDetail };
  }

  private async upsertCollectedEvents(
    events: readonly CollectedExternalUsageEvent[],
    engine: UsagePricingEngineInstance,
    projectIndex: ProjectPathIndex,
    tz: string,
    nowMs: number,
  ): Promise<number> {
    if (events.length === 0) return 0;
    const rows = events.map((event) => buildExternalEventRow(event, engine, this.projectMatcher, projectIndex, tz, nowMs));
    await this.store.upsertExternalEventsBatch(rows, UPSERT_BATCH_SIZE);
    return rows.length;
  }

  private async syncQuotas(params: {
    force: boolean;
    nowMs: number;
    homeDir: string;
    lilkaDataDir: string;
    sourceFilter: string | null;
    enabledQuotaProbes: Record<string, boolean>;
  }): Promise<SyncQuotaProbeSummary[]> {
    const subscriptions = await this.store.listSubscriptions();
    const targetProviders = this.quotaProbe.listSupportedProviders().filter((provider) => {
      if (params.sourceFilter && provider !== params.sourceFilter) return false;
      if (params.enabledQuotaProbes[provider] === false) return false;
      return !isQuotaProbeDisabledBySubscription(provider, subscriptions);
    });
    if (targetProviders.length === 0) return [];

    const [existingRows, openRouterCreds] = await Promise.all([this.store.listQuotaSnapshots(), this.store.findOpenRouterProviderCredentials()]);
    const previousByProvider = buildPreviousSnapshotsMap(existingRows);

    return Promise.all(
      targetProviders.map((provider) =>
        this.probeSingleQuotaProvider(provider, {
          force: params.force,
          nowMs: params.nowMs,
          homeDir: params.homeDir,
          lilkaDataDir: params.lilkaDataDir,
          previous: previousByProvider.get(provider) ?? null,
          openRouterApiKey: provider === 'openrouter' ? openRouterCreds.apiKey : null,
          openRouterBaseUrl: provider === 'openrouter' ? openRouterCreds.baseUrl : null,
        }),
      ),
    );
  }

  private async probeSingleQuotaProvider(
    provider: LiveQuotaProvider,
    context: {
      force: boolean;
      nowMs: number;
      homeDir: string;
      lilkaDataDir: string;
      previous: LiveQuotaProbeSnapshot | null;
      openRouterApiKey: string | null;
      openRouterBaseUrl: string | null;
    },
  ): Promise<SyncQuotaProbeSummary> {
    try {
      const snapshot = await this.quotaProbe.probe({ provider, ...context });
      const errorDetail = sanitizeOptionalUsageError(snapshot.errorDetail);
      const planLabel = snapshot.planLabel || null;
      const windows = snapshot.windows ?? [];
      await this.store.saveQuotaSnapshot({
        provider: snapshot.provider,
        status: snapshot.status,
        planLabel,
        windowsJson: JSON.stringify(windows),
        errorCode: snapshot.errorCode ?? null,
        errorDetail,
        fetchedAtMs: snapshot.fetchedAtMs,
        retryAfterMs: snapshot.retryAfterMs ?? null,
      });

      return {
        provider: snapshot.provider,
        status: snapshot.status,
        planLabel,
        windowsCount: windows.length,
        errorCode: snapshot.errorCode ?? null,
        errorDetail,
        fetchedAtMs: snapshot.fetchedAtMs,
      };
    } catch (error) {
      return this.recordQuotaProbeFailure(provider, context.nowMs, context.previous, error);
    }
  }

  private async recordQuotaProbeFailure(
    provider: LiveQuotaProvider,
    nowMs: number,
    previous: LiveQuotaProbeSnapshot | null,
    error: unknown,
  ): Promise<SyncQuotaProbeSummary> {
    const errorDetail = sanitizeUsageErrorMessage(error);
    const planLabel = previous?.planLabel || null;
    const windows = previous?.windows ?? [];
    await this.store.saveQuotaSnapshot({
      provider,
      status: 'unavailable',
      planLabel,
      windowsJson: JSON.stringify(windows),
      errorCode: 'QUOTA_PROBE_ERROR',
      errorDetail,
      fetchedAtMs: nowMs,
      retryAfterMs: null,
    });

    return {
      provider,
      status: 'unavailable',
      planLabel,
      windowsCount: windows.length,
      errorCode: 'QUOTA_PROBE_ERROR',
      errorDetail,
      fetchedAtMs: nowMs,
    };
  }
}

function buildDisabledSyncResult(quotasOnly: boolean, startedAtMs: number): SyncUsageSourcesResult {
  return { ok: true, quotasOnly, durationMs: Date.now() - startedAtMs, pricing: null, repricedCount: 0, sources: [], quotas: [] };
}

function isCatalogCacheFresh(meta: { modelCount: number; fetchedAtMs: number | null }, force: boolean, nowMs: number): boolean {
  if (force || meta.modelCount <= 0 || meta.fetchedAtMs === null) return false;
  return nowMs - meta.fetchedAtMs < OPENROUTER_PRICING_TTL_MS;
}

function buildCatalogFallbackResult(meta: { modelCount: number; fetchedAtMs: number | null }, error: string): SyncPricingCatalogResult {
  return { status: meta.modelCount > 0 ? 'stale' : 'error', count: meta.modelCount, fetchedAtMs: meta.fetchedAtMs, error };
}

function mapCatalogModelsForStorage(
  models: ReadonlyArray<{
    modelId: string;
    name: string;
    contextLength: number | null;
    promptPrice: number;
    completionPrice: number;
    cacheReadPrice: number | null;
    cacheWritePrice: number | null;
    cacheWrite1hPrice: number | null;
    reasoningPrice: number | null;
    overrides: unknown;
    isFree: boolean;
  }>,
  fetchedAtMs: number,
) {
  return models.map((model) => ({
    modelId: model.modelId,
    name: model.name,
    contextLength: model.contextLength,
    promptPrice: model.promptPrice,
    completionPrice: model.completionPrice,
    cacheReadPrice: model.cacheReadPrice,
    cacheWritePrice: model.cacheWritePrice,
    cacheWrite1hPrice: model.cacheWrite1hPrice,
    reasoningPrice: model.reasoningPrice,
    overridesJson: model.overrides ? JSON.stringify(model.overrides) : null,
    isFree: model.isFree,
    fetchedAtMs,
  }));
}
