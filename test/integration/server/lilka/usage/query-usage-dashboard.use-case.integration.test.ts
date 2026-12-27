import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { UsageExternalCollectorPort } from '@/server/lilka/usage/domain/contracts/usage-external-collector.port';
import { UsagePricingCatalogPort } from '@/server/lilka/usage/domain/contracts/usage-pricing-catalog.port';
import { type QuotaProbeContext, UsageQuotaProbePort } from '@/server/lilka/usage/domain/contracts/usage-quota-probe.port';
import { UsageCollectorSettingsEntity } from '@/server/lilka/usage/domain/entities/usage-collector-settings.entity';
import { UsageExternalEventEntity } from '@/server/lilka/usage/domain/entities/usage-external-event.entity';
import { UsageModelAliasEntity } from '@/server/lilka/usage/domain/entities/usage-model-alias.entity';
import { UsageOpenRouterModelEntity } from '@/server/lilka/usage/domain/entities/usage-openrouter-model.entity';
import { UsageQuotaSnapshotEntity } from '@/server/lilka/usage/domain/entities/usage-quota-snapshot.entity';
import { UsageSourceWatermarkEntity } from '@/server/lilka/usage/domain/entities/usage-source-watermark.entity';
import { UsageSubscriptionEntity } from '@/server/lilka/usage/domain/entities/usage-subscription.entity';
import { UsageSyncRunEntity } from '@/server/lilka/usage/domain/entities/usage-sync-run.entity';
import { UsageBillingCategory } from '@/server/lilka/usage/domain/enums/usage-billing-category.enum';
import { UsagePricingMethod } from '@/server/lilka/usage/domain/enums/usage-pricing-method.enum';
import { UsageSourceKind } from '@/server/lilka/usage/domain/enums/usage-source-kind.enum';
import { UsagePricingEngineService } from '@/server/lilka/usage/domain/services/usage-pricing-engine.service';
import { UsageProjectMatcherService } from '@/server/lilka/usage/domain/services/usage-project-matcher.service';
import { UsageSavingsCalculatorService } from '@/server/lilka/usage/domain/services/usage-savings-calculator.service';
import { toBuckets } from '@/server/lilka/usage/domain/services/usage-time-bucket.helper';
import { ManageUsageAliasesUseCase } from '@/server/lilka/usage/domain/use-cases/manage-usage-aliases.use-case';
import { ManageUsageCollectorSettingsUseCase } from '@/server/lilka/usage/domain/use-cases/manage-usage-collector-settings.use-case';
import { ManageUsageSubscriptionsUseCase } from '@/server/lilka/usage/domain/use-cases/manage-usage-subscriptions.use-case';
import { QueryUsageDashboardUseCase } from '@/server/lilka/usage/domain/use-cases/query-usage-dashboard.use-case';
import { QueryUsageQuotasUseCase } from '@/server/lilka/usage/domain/use-cases/query-usage-quotas.use-case';
import { SyncUsageSourcesUseCase } from '@/server/lilka/usage/domain/use-cases/sync-usage-sources.use-case';
import {
  QueryUsageDashboardInputSchema,
  SyncUsageSourcesResponseSchema,
  UpdateUsageCollectorSettingsInputSchema,
  UpsertUsageSubscriptionInputSchema,
  UsageAliasListResponseSchema,
  UsageCollectorSettingsResponseSchema,
  UsageDashboardResponseSchema,
  UsageQuotasResponseSchema,
  UsageSubscriptionListResponseSchema,
} from '@/server/lilka/usage/inbound/dtos/usage.dto';
import { TypeOrmUsageStoreRepository } from '@/server/lilka/usage/outbound/repositories/typeorm-usage-store.repository';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

const NOW_MS = Date.parse('2026-12-17T16:00:00Z');
const PREV_PERIOD_MS = Date.parse('2026-11-10T16:00:00Z');

async function createTestDataSource(): Promise<DataSource> {
  // Intentionally omit oauth_connection_entity, acp_provider_entity, and trace_event_entity
  // to verify partial test schemas work safely without SQL errors.
  return new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [
      ProjectEntity,
      ProviderEntity,
      ModelEntity,
      ExecutionTraceEntity,
      ExecutionModelCallEntity,
      UsageSubscriptionEntity,
      UsageExternalEventEntity,
      UsageOpenRouterModelEntity,
      UsageModelAliasEntity,
      UsageQuotaSnapshotEntity,
      UsageSourceWatermarkEntity,
      UsageSyncRunEntity,
      UsageCollectorSettingsEntity,
    ],
  }).initialize();
}

async function seedOpenRouterCatalog(dataSource: DataSource): Promise<void> {
  const catalogRepo = dataSource.getRepository(UsageOpenRouterModelEntity);
  await catalogRepo.save([
    catalogRepo.create({
      modelId: 'anthropic/claude-sonnet-4.5',
      name: 'Claude Sonnet 4.5',
      contextLength: 200_000,
      promptPrice: 3 / 1_000_000,
      completionPrice: 15 / 1_000_000,
      cacheReadPrice: 0.3 / 1_000_000,
      cacheWritePrice: 3.75 / 1_000_000,
      cacheWrite1hPrice: null,
      reasoningPrice: null,
      overridesJson: null,
      isFree: false,
      fetchedAtMs: NOW_MS,
    }),
    catalogRepo.create({
      modelId: 'openai/gpt-5',
      name: 'GPT-5',
      contextLength: 200_000,
      promptPrice: 2 / 1_000_000,
      completionPrice: 8 / 1_000_000,
      cacheReadPrice: 0.2 / 1_000_000,
      cacheWritePrice: null,
      cacheWrite1hPrice: null,
      reasoningPrice: null,
      overridesJson: null,
      isFree: false,
      fetchedAtMs: NOW_MS,
    }),
  ]);
}

async function seedCoreEntities(dataSource: DataSource, subscriptionsUseCase: ManageUsageSubscriptionsUseCase) {
  const projectRepo = dataSource.getRepository(ProjectEntity);
  const projectAlpha = await projectRepo.save(projectRepo.create({ name: 'Alpha App', localFolderPath: '/workspaces/alpha' }));
  const projectBeta = await projectRepo.save(projectRepo.create({ name: 'Beta Service', localFolderPath: '/workspaces/beta' }));

  const providerRepo = dataSource.getRepository(ProviderEntity);
  const openRouterProvider = await providerRepo.save(
    providerRepo.create({
      name: ProviderName.OPENROUTER,
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: 'sk-or-test-key',
      billingMode: ProviderBillingMode.METERED,
    }),
  );
  const openaiSubProvider = await providerRepo.save(
    providerRepo.create({ name: ProviderName.OPENAI, baseUrl: 'https://api.openai.com/v1', billingMode: ProviderBillingMode.SUBSCRIPTION }),
  );
  const openaiMeteredProvider = await providerRepo.save(
    providerRepo.create({ name: ProviderName.OPENAI, baseUrl: 'https://api.openai.com/v1', billingMode: ProviderBillingMode.METERED }),
  );

  const modelRepo = dataSource.getRepository(ModelEntity);
  const meteredModel = await modelRepo.save(
    modelRepo.create({
      provider: openRouterProvider,
      name: 'gpt-5',
      openRouterId: 'openai/gpt-5',
      pricePerMTokensIn: 2,
      pricePerMTokensOut: 8,
      pricePerMTokensCachedIn: 0.2,
    }),
  );
  const unpricedModel = await modelRepo.save(
    modelRepo.create({ provider: openRouterProvider, name: 'custom-unpriced-internal', pricePerMTokensIn: null, pricePerMTokensOut: null }),
  );
  const customPricedModel = await modelRepo.save(
    modelRepo.create({ provider: openaiMeteredProvider, name: 'private-corp-v1', pricePerMTokensIn: 4, pricePerMTokensOut: 12 }),
  );
  const subModel = await modelRepo.save(modelRepo.create({ provider: openaiSubProvider, name: 'gpt-5', openRouterId: 'openai/gpt-5' }));

  await subscriptionsUseCase.upsert({
    presetId: 'openrouter-api',
    linkedProviderId: openRouterProvider.id,
    quotaLimitType: 'usd_equiv',
    quotaLimitValue: 50,
    quotaWindow: 'monthly',
    renewalDayOfMonth: 1,
  });
  const chatGptSub = await subscriptionsUseCase.upsert({
    presetId: 'chatgpt-plus',
    linkedProviderId: openaiSubProvider.id,
    monthlyPriceUsd: 20,
  });
  const openaiApiSub = await subscriptionsUseCase.upsert({
    presetId: 'openai-api',
    linkedProviderId: openaiMeteredProvider.id,
    quotaLimitType: 'usd_equiv',
    quotaLimitValue: 100,
    quotaWindow: 'monthly',
    renewalDayOfMonth: 1,
  });
  const enterpriseSub = await subscriptionsUseCase.upsert({
    presetId: 'claude-enterprise',
    companyFunded: true,
    monthlyPriceUsd: 99,
    seatMonthlyCostUsd: 60,
    externalSources: ['claude'],
  });
  expect(enterpriseSub.monthlyPriceUsd).toBe(0);
  expect(enterpriseSub.liveQuotaEnabled).toBe(false);

  return {
    projectAlpha,
    projectBeta,
    openRouterProvider,
    meteredModel,
    unpricedModel,
    customPricedModel,
    subModel,
    chatGptSub,
    openaiApiSub,
  };
}

async function seedQuotaSnapshots(dataSource: DataSource): Promise<void> {
  const quotaRepo = dataSource.getRepository(UsageQuotaSnapshotEntity);
  await quotaRepo.save([
    quotaRepo.create({
      provider: 'openrouter',
      status: 'ok',
      planLabel: 'OpenRouter API Key',
      windowsJson: JSON.stringify([
        {
          group: 'budget',
          label: 'Monthly Limit',
          shortLabel: 'Limit',
          usedPercent: 20,
          remainingPercent: 80,
          usedValue: 10,
          limitValue: 50,
          unit: 'USD',
          resetsAt: '2027-01-01T00:00:00.000Z',
        },
      ]),
      fetchedAtMs: NOW_MS,
    }),
    quotaRepo.create({
      provider: 'cursor',
      status: 'unavailable',
      planLabel: null,
      windowsJson: '[]',
      errorCode: 'CURSOR_AUTH_MISSING',
      errorDetail: 'No Cursor session token found',
      fetchedAtMs: NOW_MS,
    }),
  ]);
}

async function seedCallsAndEvents(dataSource: DataSource, seeded: Awaited<ReturnType<typeof seedCoreEntities>>): Promise<void> {
  const traceRepo = dataSource.getRepository(ExecutionTraceEntity);
  const traceAlpha = await traceRepo.save(traceRepo.create({ projectId: seeded.projectAlpha.id, kind: 'conversation', generationRunId: 'run-alpha-1' }));
  const traceBeta = await traceRepo.save(traceRepo.create({ projectId: seeded.projectBeta.id, kind: 'conversation', generationRunId: 'run-beta-1' }));
  const tracePrev = await traceRepo.save(traceRepo.create({ projectId: seeded.projectAlpha.id, kind: 'conversation', generationRunId: 'run-alpha-prev' }));

  const callRepo = dataSource.getRepository(ExecutionModelCallEntity);
  await callRepo.save([
    callRepo.create({
      executionId: traceAlpha.id,
      idempotencyKey: 'call-alpha-metered',
      providerKind: 'ai-sdk',
      modelId: seeded.meteredModel.id,
      status: 'completed',
      preparedAt: new Date(NOW_MS),
      createdAt: new Date(NOW_MS),
      usage: { inputTokens: 1_000_000, outputTokens: 1_000_000, totalTokens: 2_000_000, costStatus: 'calculated', costUsd: 10 },
    }),
    callRepo.create({
      executionId: traceAlpha.id,
      idempotencyKey: 'call-alpha-unpriced',
      providerKind: 'ai-sdk',
      modelId: seeded.unpricedModel.id,
      status: 'completed',
      preparedAt: new Date(NOW_MS),
      createdAt: new Date(NOW_MS),
      usage: { inputTokens: 5_000, outputTokens: 2_000, totalTokens: 7_000, costStatus: 'unavailable', costUsd: 999 },
    }),
    callRepo.create({
      executionId: traceAlpha.id,
      idempotencyKey: 'call-alpha-sub',
      providerKind: 'ai-sdk',
      modelId: seeded.subModel.id,
      status: 'completed',
      preparedAt: new Date(NOW_MS),
      createdAt: new Date(NOW_MS),
      usage: { inputTokens: 5_000_000, outputTokens: 5_000_000, totalTokens: 10_000_000, costStatus: 'unavailable' },
    }),
    callRepo.create({
      executionId: traceAlpha.id,
      idempotencyKey: 'call-alpha-acp',
      providerKind: 'acp',
      modelId: 'acp',
      status: 'completed',
      preparedAt: new Date(NOW_MS),
      sentAt: new Date(NOW_MS),
      completedAt: new Date(NOW_MS + 5_000),
      createdAt: new Date(NOW_MS),
      usage: { contextWindow: 200_000, costStatus: 'unavailable', acpSessionId: 'sess-acp-dedup', acpRegistryId: 'claude-acp' },
    }),
    callRepo.create({
      executionId: traceBeta.id,
      idempotencyKey: 'call-beta-metered',
      providerKind: 'ai-sdk',
      modelId: seeded.meteredModel.id,
      status: 'completed',
      preparedAt: new Date(NOW_MS),
      createdAt: new Date(NOW_MS),
      usage: { inputTokens: 500_000, outputTokens: 500_000, totalTokens: 1_000_000, costStatus: 'calculated', costUsd: 5 },
    }),
    callRepo.create({
      executionId: traceBeta.id,
      idempotencyKey: 'call-beta-custom-openai-api',
      providerKind: 'ai-sdk',
      modelId: seeded.customPricedModel.id,
      status: 'completed',
      preparedAt: new Date(NOW_MS),
      createdAt: new Date(NOW_MS),
      usage: { inputTokens: 500_000, outputTokens: 250_000, totalTokens: 750_000, costStatus: 'calculated', costUsd: 5 },
    }),
    callRepo.create({
      executionId: tracePrev.id,
      idempotencyKey: 'call-alpha-prev',
      providerKind: 'ai-sdk',
      modelId: seeded.meteredModel.id,
      status: 'completed',
      preparedAt: new Date(PREV_PERIOD_MS),
      createdAt: new Date(PREV_PERIOD_MS),
      usage: { inputTokens: 500_000, outputTokens: 500_000, totalTokens: 1_000_000, costStatus: 'calculated', costUsd: 5 },
    }),
  ]);

  const extRepo = dataSource.getRepository(UsageExternalEventEntity);
  const todayBuckets = toBuckets(NOW_MS, 'UTC');
  await extRepo.save([
    extRepo.create({
      eventKey: 'claude:dedup-1',
      source: UsageSourceKind.CLAUDE,
      defaultBillingMode: UsageBillingCategory.ENTERPRISE,
      occurredAtMs: NOW_MS + 1_000,
      ...todayBuckets,
      sessionId: 'sess-acp-dedup',
      cwd: '/workspaces/alpha',
      projectId: seeded.projectAlpha.id,
      projectName: seeded.projectAlpha.name,
      rawModel: 'claude-sonnet-4-5',
      resolvedModel: 'anthropic/claude-sonnet-4.5',
      inputTokens: 100_000,
      outputTokens: 100_000,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      cacheWrite1hTokens: 0,
      reasoningTokens: 0,
      reasoningIncludedInOutput: false,
      totalTokens: 200_000,
      apiEquivUsd: 1.8,
      tokenAccuracy: 'exact',
      pricingMethod: UsagePricingMethod.OPENROUTER_EXACT,
      createdAtMs: NOW_MS,
    }),
    extRepo.create({
      eventKey: 'claude:standalone-1',
      source: UsageSourceKind.CLAUDE,
      defaultBillingMode: UsageBillingCategory.ENTERPRISE,
      occurredAtMs: NOW_MS + 5_000,
      ...todayBuckets,
      sessionId: 'claude-cli-only-session',
      cwd: '/workspaces/alpha/packages/api',
      projectId: seeded.projectAlpha.id,
      projectName: seeded.projectAlpha.name,
      rawModel: 'claude-sonnet-4-5',
      resolvedModel: 'anthropic/claude-sonnet-4.5',
      inputTokens: 10_000_000,
      outputTokens: 10_000_000,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      cacheWrite1hTokens: 0,
      reasoningTokens: 0,
      reasoningIncludedInOutput: false,
      totalTokens: 20_000_000,
      apiEquivUsd: 180,
      tokenAccuracy: 'exact',
      pricingMethod: UsagePricingMethod.OPENROUTER_EXACT,
      createdAtMs: NOW_MS,
    }),
  ]);
}

describe('QueryUsageDashboardUseCase & Usage Domain (SQLite integration)', () => {
  let dataSource: DataSource;
  let store: TypeOrmUsageStoreRepository;
  let collectorSettingsUseCase: ManageUsageCollectorSettingsUseCase;
  let subscriptionsUseCase: ManageUsageSubscriptionsUseCase;
  let aliasesUseCase: ManageUsageAliasesUseCase;
  let quotasUseCase: QueryUsageQuotasUseCase;
  let dashboardUseCase: QueryUsageDashboardUseCase;
  let pricingEngine: UsagePricingEngineService;
  let projectMatcher: UsageProjectMatcherService;

  let projectAlphaId = '';
  let projectBetaId = '';
  let openRouterProviderId = '';
  let chatGptSubId = '';
  let openaiApiSubId = '';

  beforeAll(async () => {
    dataSource = await createTestDataSource();
    store = new TypeOrmUsageStoreRepository(dataSource);
    pricingEngine = new UsagePricingEngineService();
    const savingsCalculator = new UsageSavingsCalculatorService();
    projectMatcher = new UsageProjectMatcherService();

    collectorSettingsUseCase = new ManageUsageCollectorSettingsUseCase(store);
    subscriptionsUseCase = new ManageUsageSubscriptionsUseCase(store);
    aliasesUseCase = new ManageUsageAliasesUseCase(store, pricingEngine);
    quotasUseCase = new QueryUsageQuotasUseCase(store, savingsCalculator, pricingEngine, projectMatcher, collectorSettingsUseCase);
    dashboardUseCase = new QueryUsageDashboardUseCase(store, quotasUseCase);

    await collectorSettingsUseCase.update({ timezone: 'UTC' });
    await seedOpenRouterCatalog(dataSource);
    const seeded = await seedCoreEntities(dataSource, subscriptionsUseCase);
    await seedQuotaSnapshots(dataSource);
    await seedCallsAndEvents(dataSource, seeded);

    projectAlphaId = seeded.projectAlpha.id;
    projectBetaId = seeded.projectBeta.id;
    openRouterProviderId = seeded.openRouterProvider.id;
    chatGptSubId = seeded.chatGptSub.id;
    openaiApiSubId = seeded.openaiApiSub.id;
  });

  afterAll(async () => {
    await dataSource?.destroy();
  });

  it('merges Lilka + external events, deduplicates ACP, isolates shared-provider quotas, and populates configured model rates', async () => {
    // Default liveQuotasEnabled=false in NODE_ENV=test -> liveQuotas hidden!
    const dashboardDisabledQuotas = await dashboardUseCase.execute({ range: '30d', granularity: 'daily', nowMs: NOW_MS });
    expect(dashboardDisabledQuotas.quotas.liveQuotas).toEqual([]);

    await collectorSettingsUseCase.update({ liveQuotasEnabled: true });
    const dashboard = await dashboardUseCase.execute({ range: '30d', granularity: 'daily', nowMs: NOW_MS });
    const parsed = UsageDashboardResponseSchema.parse(dashboard);
    expect(parsed.meta.deduplicatedAcpEvents).toBe(1);
    expect(parsed.meta.enrichedAcpCalls).toBe(1);

    // 7 calls total (Alpha: metered $10, unpriced $0 [stale costUsd=999 ignored!], ChatGPT Plus $50, enriched ACP $1.80, external claude $180;
    // Beta: OpenRouter metered $5, OpenAI API metered $5)
    expect(dashboard.totals.requests).toBe(7);
    expect(dashboard.totals.unpricedCalls).toBe(1);
    expect(dashboard.totals.pricedCalls).toBe(6);
    expect(dashboard.totals.meteredSpendUsd).toBeCloseTo(20, 4);
    expect(dashboard.totals.subscriptionApiEquivUsd).toBeCloseTo(50, 4);
    expect(dashboard.totals.enterpriseApiEquivUsd).toBeCloseTo(181.8, 4);
    expect(dashboard.totals.apiEquivUsd).toBeCloseTo(251.8, 4);

    // Savings: ChatGPT Plus ($50 - $20 = $30) + Claude Enterprise ($181.80) = $211.80
    expect(dashboard.savings.personalSubscriptionPeriodCostUsd).toBe(20);
    expect(dashboard.savings.totalPersonalOutOfPocketUsd).toBe(40);
    expect(dashboard.savings.personalSavingsUsd).toBeCloseTo(211.8, 4);
    expect(dashboard.savings.corporateSeatPeriodCostUsd).toBe(60);
    expect(dashboard.savings.corporateNetValueUsd).toBeCloseTo(121.8, 4);

    // Live quota filtering: OpenRouter shown, unavailable CURSOR_AUTH_MISSING without active sub hidden!
    expect(dashboard.quotas.liveQuotas.map((q) => q.provider)).toEqual(['openrouter']);

    // Quota isolation: OpenAI API Budget ($5) does NOT leak ChatGPT Plus ($50) usage!
    const openaiApiQuota = dashboard.quotas.configuredQuotas.find((q) => q.subscriptionId === openaiApiSubId)!;
    expect(openaiApiQuota.usedValue).toBeCloseTo(5, 4);

    // Provider table & availableProviders keep ChatGPT Plus and OpenAI API separate via composite keys!
    const providerKeys = dashboard.providers.map((p) => p.providerKey);
    expect(providerKeys).toContain(`sub:${chatGptSubId}`);
    expect(providerKeys).toContain(`sub:${openaiApiSubId}`);

    // Configured ModelEntity rate fallback when model isn't in OpenRouter catalog
    const privateModelRow = dashboard.models.find((m) => m.rawModel === 'private-corp-v1')!;
    expect(privateModelRow.promptPerMillion).toBe(4);
    expect(privateModelRow.completionPerMillion).toBe(12);
  });

  it('allocates project-scope savings proportionally, filters subscriptions by secondary filters, and validates scoped quotas', async () => {
    const betaDashboard = await dashboardUseCase.execute({ range: '30d', projectId: projectBetaId, nowMs: NOW_MS });
    UsageDashboardResponseSchema.parse(betaDashboard);
    // Beta never used ChatGPT Plus or Claude Enterprise -> omitted from Beta's savings!
    expect(betaDashboard.savings.personalSubscriptionPeriodCostUsd).toBe(0);
    expect(betaDashboard.savings.corporateSeatPeriodCostUsd).toBe(0);
    expect(betaDashboard.savings.meteredSpendUsd).toBeCloseTo(10, 4);

    const meteredOnly = await dashboardUseCase.execute({ range: '30d', billingCategory: UsageBillingCategory.METERED, nowMs: NOW_MS });
    expect(meteredOnly.savings.personalSubscriptionPeriodCostUsd).toBe(0);
    expect(meteredOnly.savings.corporateSeatPeriodCostUsd).toBe(0);

    // Filtering by composite subscription provider key isolates strictly that subscription
    const chatGptOnly = await dashboardUseCase.execute({ range: '30d', provider: `sub:${chatGptSubId}`, nowMs: NOW_MS });
    expect(chatGptOnly.totals.requests).toBe(1);
    expect(chatGptOnly.totals.subscriptionApiEquivUsd).toBeCloseTo(50, 4);

    const scopedAlpha = await dashboardUseCase.execute({ range: '30d', projectId: projectAlphaId, nowMs: NOW_MS });
    const openRouterConfigured = scopedAlpha.quotas.configuredQuotas.find((q) => q.providerKey === 'openrouter')!;
    expect(openRouterConfigured.usedValue).toBeCloseTo(15, 4);
    expect(openRouterConfigured.projectSharePct).toBeCloseTo(66.7, 1);

    const openRouterLive = scopedAlpha.quotas.liveQuotas.find((q) => q.provider === 'openrouter')!;
    expect(openRouterLive.projectSharePct).toBeCloseTo(66.7, 1);

    const betaQuotas = await quotasUseCase.execute({ range: '30d', projectId: projectBetaId, nowMs: NOW_MS });
    UsageQuotasResponseSchema.parse(betaQuotas);
    const betaOpenRouter = betaQuotas.configuredQuotas.find((q) => q.providerKey === 'openrouter')!;
    expect(betaOpenRouter.projectSharePct).toBeCloseTo(33.3, 1);
  });

  it('includes unpriced Lilka calls in alias listing, normalizes patterns lowercase, and restores defaults case-insensitively', async () => {
    const subsList = await subscriptionsUseCase.list();
    UsageSubscriptionListResponseSchema.parse(subsList);
    expect(subsList.presets.length).toBeGreaterThanOrEqual(30);

    const extRepo = dataSource.getRepository(UsageExternalEventEntity);
    await extRepo.save(
      extRepo.create({
        eventKey: 'opencode:unpriced-test',
        source: UsageSourceKind.OPENCODE,
        defaultBillingMode: UsageBillingCategory.FREE,
        occurredAtMs: NOW_MS,
        ...toBuckets(NOW_MS, 'UTC'),
        rawModel: 'mystery-router-v1',
        resolvedModel: null,
        inputTokens: 1_000_000,
        outputTokens: 500_000,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        cacheWrite1hTokens: 0,
        reasoningTokens: 0,
        reasoningIncludedInOutput: false,
        totalTokens: 1_500_000,
        apiEquivUsd: 0,
        tokenAccuracy: 'exact',
        pricingMethod: UsagePricingMethod.UNPRICED,
        createdAtMs: NOW_MS,
      }),
    );

    const aliasesBefore = await aliasesUseCase.list();
    UsageAliasListResponseSchema.parse(aliasesBefore);
    expect(aliasesBefore.unpricedModels.some((m) => m.rawModel === 'mystery-router-v1')).toBe(true);
    expect(aliasesBefore.unpricedModels.some((m) => m.source === 'lilka' && m.rawModel === 'custom-unpriced-internal')).toBe(true);

    const setResult = await aliasesUseCase.set({ pattern: 'MYSTERY-ROUTER-V1', targetModelId: 'openai/gpt-5', note: 'Test mapping' });
    expect(setResult.alias.pattern).toBe('mystery-router-v1');
    expect(setResult.repricedCount).toBeGreaterThanOrEqual(1);

    const repricedRow = await extRepo.findOneBy({ eventKey: 'opencode:unpriced-test' });
    expect(repricedRow!.resolvedModel).toBe('openai/gpt-5');
    expect(repricedRow!.pricingMethod).toBe(UsagePricingMethod.ALIAS_REFERENCE);

    const delResult = await aliasesUseCase.delete('MYSTERY-ROUTER-V1');
    expect(delResult.restoredDefault).toBe(false);

    // Override default alias with mixed case and verify delete restores cleanly without duplicates
    await aliasesUseCase.set({ pattern: 'KIRO:AUTO', targetModelId: 'openai/gpt-5' });
    const restored = await aliasesUseCase.delete('KIRO:AUTO');
    expect(restored.restoredDefault).toBe(true);
  });

  it('enforces env kill-switch, separates sync locks, sanitizes secrets in errors, and validates strict DTO bounds', async () => {
    let catalogFetches = 0;
    let collectorRuns = 0;
    let capturedOpenRouterKey: string | null | undefined;

    class StubCatalogPort extends UsagePricingCatalogPort {
      async fetchCatalog() {
        catalogFetches += 1;
        return { ok: true as const, models: [], fetchedAtMs: NOW_MS };
      }
    }
    class StubCollectorPort extends UsageExternalCollectorPort {
      listSupportedSources() {
        return [UsageSourceKind.CLAUDE];
      }
      async detectInstalledSources() {
        return [UsageSourceKind.CLAUDE];
      }
      async collect() {
        collectorRuns += 1;
        throw new Error('Failed Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.sig12345 sk-secret-token-99999');
      }
    }
    class StubQuotaProbePort extends UsageQuotaProbePort {
      listSupportedProviders() {
        return ['openrouter'] as const;
      }
      async probe(context: QuotaProbeContext) {
        capturedOpenRouterKey = context.openRouterApiKey;
        return {
          provider: context.provider,
          status: 'ok' as const,
          planLabel: 'OpenRouter API',
          windows: [],
          errorCode: null,
          errorDetail: null,
          fetchedAtMs: context.nowMs,
          retryAfterMs: null,
        };
      }
    }

    const syncUseCase = new SyncUsageSourcesUseCase(
      store,
      new StubCatalogPort(),
      new StubCollectorPort(),
      new StubQuotaProbePort(),
      pricingEngine,
      projectMatcher,
      collectorSettingsUseCase,
      aliasesUseCase,
    );

    // Security HIGH-1: env kill-switch blocks EVERYTHING even with DB enabled + force=true
    await collectorSettingsUseCase.update({ externalSyncEnabled: true, liveQuotasEnabled: true });
    process.env.LILKA_DISABLE_EXTERNAL_USAGE_COLLECTORS = 'true';
    try {
      const blocked = await syncUseCase.execute({ force: true, nowMs: NOW_MS });
      expect(blocked.pricing).toBeNull();
      expect(blocked.sources).toEqual([]);
      expect(blocked.quotas).toEqual([]);
      expect(catalogFetches).toBe(0);
      expect(collectorRuns).toBe(0);
    } finally {
      delete process.env.LILKA_DISABLE_EXTERNAL_USAGE_COLLECTORS;
    }

    // quotasOnly does NOT bypass liveQuotasEnabled=false via force=true
    await collectorSettingsUseCase.update({ liveQuotasEnabled: false });
    const skippedQuotas = await syncUseCase.execute({ quotasOnly: true, force: true, nowMs: NOW_MS });
    expect(skippedQuotas.quotas).toEqual([]);

    // Enabled full sync coalesces concurrent runs, forwards OpenRouter key, and redacts secrets in errorDetail
    await collectorSettingsUseCase.update({ externalSyncEnabled: true, liveQuotasEnabled: true });
    const [r1, r2] = await Promise.all([syncUseCase.execute({ nowMs: NOW_MS }), syncUseCase.execute({ nowMs: NOW_MS })]);
    expect(r1).toBe(r2);
    expect(capturedOpenRouterKey).toBe('sk-or-test-key');
    expect(r1.sources[0]!.errorDetail).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(r1.sources[0]!.errorDetail).not.toContain('sk-secret-token-99999');
    SyncUsageSourcesResponseSchema.parse(r1);
    expect(openRouterProviderId.length).toBeGreaterThan(0);

    // Security MEDIUM-4 DTO validation: invalid calendar dates, unknown keys, and upper bounds rejected
    expect(QueryUsageDashboardInputSchema.safeParse({ from: '2026-02-30' }).success).toBe(false);
    expect(QueryUsageDashboardInputSchema.safeParse({ from: '9999-99-99' }).success).toBe(false);
    expect(QueryUsageDashboardInputSchema.safeParse({ from: '2024-02-29' }).success).toBe(true);
    expect(UpdateUsageCollectorSettingsInputSchema.safeParse({ enabledSources: { rogue: true } }).success).toBe(false);
    expect(UpsertUsageSubscriptionInputSchema.safeParse({ monthlyPriceUsd: 2_000_000 }).success).toBe(false);

    const updatedSettings = await collectorSettingsUseCase.update({ enabledSources: { claude: false } });
    UsageCollectorSettingsResponseSchema.parse(updatedSettings);
    expect(updatedSettings.enabledSources.claude).toBe(false);
  });

  it('handles Anthropic-style ACP cacheReadTokens/cacheWriteTokens, canonical keys, calendar-month proration, and enterprise suggestions', async () => {
    const providerRepo = dataSource.getRepository(ProviderEntity);
    const entProvider = await providerRepo.save(
      providerRepo.create({ name: ProviderName.BEDROCK, baseUrl: 'https://bedrock.amazonaws.com', billingMode: ProviderBillingMode.ENTERPRISE }),
    );
    const subsList = await subscriptionsUseCase.list();
    const bedrockSuggestion = subsList.suggestions.find((s) => s.linkedProviderId === entProvider.id)!;
    expect(bedrockSuggestion.presetId).toBe('bedrock-enterprise');
    expect(bedrockSuggestion.planTier).toBe('enterprise');

    // Reconcile free/metered upsert & skip provider billingMode sync when inactive
    const inactiveFree = await subscriptionsUseCase.upsert({
      name: 'Inactive Free Trial',
      providerKey: 'bedrock',
      planTier: 'free',
      companyFunded: true,
      monthlyPriceUsd: 50,
      linkedProviderId: entProvider.id,
      active: false,
    });
    expect(inactiveFree.companyFunded).toBe(false);
    expect(inactiveFree.monthlyPriceUsd).toBe(0);
    const reloadedBedrock = await providerRepo.findOneBy({ id: entProvider.id });
    expect(reloadedBedrock!.billingMode).toBe(ProviderBillingMode.ENTERPRISE);

    // P0-1: Anthropic-style ACP call with cachedInputTokens > inputTokens, cacheWriteTokens, acpModel, and canonical key normalization
    const traceRepo = dataSource.getRepository(ExecutionTraceEntity);
    const acpTrace = await traceRepo.save(traceRepo.create({ projectId: projectAlphaId, kind: 'conversation', generationRunId: 'run-acp-p01' }));
    const callRepo = dataSource.getRepository(ExecutionModelCallEntity);
    const dec31Ms = Date.parse('2026-12-31T20:00:00Z');
    await callRepo.save(
      callRepo.create({
        executionId: acpTrace.id,
        idempotencyKey: 'call-acp-anthropic-style',
        providerKind: 'acp',
        modelId: 'acp-internal-id',
        status: 'completed',
        preparedAt: new Date(dec31Ms),
        createdAt: new Date(dec31Ms),
        usage: {
          inputTokens: 100,
          cachedInputTokens: 50_000,
          cacheWriteTokens: 2_000,
          outputTokens: 500,
          acpModel: 'claude-sonnet-4-5',
          acpRegistryId: 'claude-code-acp',
          acpProviderName: 'Claude Code',
          costStatus: 'unavailable',
          costUsd: 123,
        },
      }),
    );

    // Calendar month proration on Dec 31 (31 days in Dec -> 1.0x monthly fee!)
    const monthDashboard = await dashboardUseCase.execute({ range: 'month', nowMs: dec31Ms });
    expect(monthDashboard.savings.rangeDays).toBe(31);
    expect(monthDashboard.meta.rangeDays).toBe(31);
    expect(monthDashboard.savings.personalSubscriptionPeriodCostUsd).toBe(20);

    const dataset = await quotasUseCase.loadUnifiedDataset(dec31Ms);
    const acpRecord = dataset.records.find((r) => r.rawModel === 'claude-sonnet-4-5' && r.cacheWriteTokens === 2_000)!;
    expect(acpRecord.providerKey).toBe('claude');
    expect(acpRecord.inputTokens).toBe(100);
    expect(acpRecord.cacheReadTokens).toBe(50_000);
    expect(acpRecord.cacheWriteTokens).toBe(2_000);
    expect(acpRecord.totalTokens).toBe(52_600);

    // Scopes 'lilka' and 'other' cleanly partition 'all'
    const [globalDash, lilkaDash, otherDash] = await Promise.all([
      dashboardUseCase.execute({ range: 'all', scope: 'all', nowMs: dec31Ms }),
      dashboardUseCase.execute({ range: 'all', scope: 'lilka', nowMs: dec31Ms }),
      dashboardUseCase.execute({ range: 'all', scope: 'other', nowMs: dec31Ms }),
    ]);
    expect(lilkaDash.totals.requests + otherDash.totals.requests).toBe(globalDash.totals.requests);
    expect(lilkaDash.totals.totalTokens + otherDash.totals.totalTokens).toBe(globalDash.totals.totalTokens);
    expect(lilkaDash.totals.requests).toBeGreaterThan(0);
    expect(otherDash.totals.requests).toBeGreaterThan(0);

    // Configured Lilka projects with 0 usage in the period still appear in dashboard.projects
    const projectRepo = dataSource.getRepository(ProjectEntity);
    const idleProject = await projectRepo.save(projectRepo.create({ name: 'Paramount Idle', localFolderPath: '/workspaces/paramount' }));
    const dashWithIdle = await dashboardUseCase.execute({ range: '30d', scope: 'all', nowMs: dec31Ms });
    const idleSummary = dashWithIdle.projects.find((p) => p.projectId === idleProject.id);
    expect(idleSummary).toBeDefined();
    expect(idleSummary?.projectName).toBe('Paramount Idle');
    expect(idleSummary?.projectKind).toBe('lilka');
    expect(idleSummary?.requests).toBe(0);
    expect(idleSummary?.apiEquivUsd).toBe(0);

    // Large Kiro-scale watermark + double-pass external event upserts never exceed SQLite limits or collide on id
    const largeWatermarks = Array.from({ length: 1_650 }, (_, idx) => ({
      source: UsageSourceKind.KIRO,
      scope: `kiro-session-${idx}`,
      mtimeMs: dec31Ms,
      byteOffset: 1024 + idx,
      cursorValue: null,
      updatedAtMs: dec31Ms,
    }));
    await store.saveWatermarks(largeWatermarks);
    await store.saveWatermarks(largeWatermarks);
    const savedWms = await store.listWatermarksBySource(UsageSourceKind.KIRO);
    expect(savedWms).toHaveLength(1_650);

    const kiroBatch = Array.from({ length: 80 }, (_, idx) => ({
      eventKey: `kiro:integration-batch:${idx}`,
      source: UsageSourceKind.KIRO,
      subProvider: 'aws-idc',
      defaultBillingMode: UsageBillingCategory.ENTERPRISE,
      occurredAtMs: dec31Ms,
      ...toBuckets(dec31Ms, 'UTC'),
      sessionId: `kiro-session-${idx}`,
      cwd: '/workspaces/paramount',
      projectId: idleProject.id,
      projectName: idleProject.name,
      rawModel: 'auto',
      resolvedModel: 'anthropic/claude-sonnet-4.5',
      inputTokens: 100,
      outputTokens: 50,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      cacheWrite1hTokens: 0,
      reasoningTokens: 0,
      reasoningIncludedInOutput: true,
      totalTokens: 150,
      providerCredits: 0.1,
      providerCostUsd: null,
      providerChargedUsd: null,
      apiEquivUsd: 0.01,
      tokenAccuracy: 'estimated' as const,
      pricingMethod: UsagePricingMethod.OPENROUTER_EXACT,
      createdAtMs: dec31Ms,
    }));
    await store.upsertExternalEventsBatch(kiroBatch);
    await store.upsertExternalEventsBatch(kiroBatch);
    const dashAfterKiro = await dashboardUseCase.execute({ range: '30d', projectId: idleProject.id, nowMs: dec31Ms });
    expect(dashAfterKiro.totals.requests).toBe(80);
  });
});
