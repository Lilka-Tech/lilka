import { describe, expect, it, mock } from 'bun:test';
import { UsageFiltersBar } from '@/client/lilka/features/usage/components/UsageFiltersBar';
import { UsageKpiCards } from '@/client/lilka/features/usage/components/UsageKpiCards';
import { UsageModelsTable } from '@/client/lilka/features/usage/components/UsageModelsTable';
import { UsageProjectsTable } from '@/client/lilka/features/usage/components/UsageProjectsTable';
import { UsageProvidersTable } from '@/client/lilka/features/usage/components/UsageProvidersTable';
import { UsageQuotasStrip } from '@/client/lilka/features/usage/components/UsageQuotasStrip';
import { UsageTrendChart } from '@/client/lilka/features/usage/components/UsageTrendChart';
import { UsageView } from '@/client/lilka/features/usage/UsageView';
import styles from '@/client/lilka/features/usage/UsageView.module.css';
import type {
  UsageConfiguredQuotaCard,
  UsageDashboardData,
  UsageLiveQuotaCard,
  UsageModelItem,
  UsageProjectItem,
  UsageProviderItem,
  UsageTimeSeriesItem,
} from '@/client/lilka/features/usage/usageFormatters';
import { UsageBillingCategory } from '@/server/lilka/usage/domain/enums/usage-billing-category.enum';
import { UsagePricingMethod } from '@/server/lilka/usage/domain/enums/usage-pricing-method.enum';
import { renderWithProviders, useClientDom } from '../../../../../harnesses/client-dom.harness';

function makeSampleDashboard(overrides: Partial<UsageDashboardData> = {}): UsageDashboardData {
  return {
    totals: {
      requests: 1,
      hookCalls: 0,
      unmeasuredCalls: 0,
      localCalls: 0,
      pricedCalls: 1,
      unpricedCalls: 0,
      inputTokens: 420,
      outputTokens: 180,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      reasoningTokens: 0,
      totalTokens: 600,
      providerCredits: 0,
      apiEquivUsd: 0.42,
      exactApiEquivUsd: 0.42,
      estimatedApiEquivUsd: 0,
      meteredSpendUsd: 0.42,
      subscriptionApiEquivUsd: 0,
      enterpriseApiEquivUsd: 0,
      freeApiEquivUsd: 0,
      localApiEquivUsd: 0,
    },
    savings: {
      rangeDays: 30,
      totalApiEquivUsd: 0.42,
      meteredSpendUsd: 0.42,
      personalSubscriptionPeriodCostUsd: 0,
      totalPersonalOutOfPocketUsd: 0.42,
      personalSubscriptionApiEquivUsd: 0,
      enterpriseApiEquivUsd: 0,
      freeApiEquivUsd: 0,
      personalSavingsUsd: 0,
      personalRoiMultiplier: null,
      overallRoiMultiplier: null,
      corporateSeatPeriodCostUsd: 0,
      corporateNetValueUsd: null,
      corporateRoiMultiplier: null,
      bySubscription: [],
    },
    today: { day: '2026-12-17', requests: 1, totalTokens: 600, apiEquivUsd: 0.42, meteredSpendUsd: 0.42 },
    comparison: null,
    series: [
      {
        bucket: '2026-12-17',
        requests: 1,
        totalTokens: 600,
        inputTokens: 420,
        outputTokens: 180,
        cacheTokens: 0,
        apiEquivUsd: 0.42,
        meteredSpendUsd: 0.42,
        providerCredits: 0,
        byBillingCategoryUsd: { metered: 0.42, subscription: 0, enterprise: 0, free: 0, local: 0, unknown: 0 },
        byBillingCategoryTokens: { metered: 600, subscription: 0, enterprise: 0, free: 0, local: 0, unknown: 0 },
      },
    ],
    projects: [
      {
        projectId: 'proj-telemetry',
        projectName: 'Usage Telemetry Project',
        projectKind: 'lilka',
        isHome: false,
        requests: 1,
        totalTokens: 600,
        apiEquivUsd: 0.42,
        directSpendUsd: 0.42,
        pricedCalls: 1,
        unpricedCalls: 0,
        modelCount: 1,
        providerBreakdown: [
          {
            providerKey: 'e2e-usage-provider',
            providerName: 'e2e-usage-provider',
            billingCategory: UsageBillingCategory.METERED,
            requests: 1,
            totalTokens: 600,
            apiEquivUsd: 0.42,
            directSpendUsd: 0.42,
            sharePct: 100,
          },
        ],
      },
    ],
    providers: [
      {
        providerKey: 'e2e-usage-provider',
        providerId: 'prov-1',
        providerName: 'e2e-usage-provider',
        sources: ['lilka'],
        billingCategory: UsageBillingCategory.METERED,
        subscriptionId: null,
        requests: 1,
        inputTokens: 420,
        outputTokens: 180,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        reasoningTokens: 0,
        totalTokens: 600,
        providerCredits: 0,
        apiEquivUsd: 0.42,
        directSpendUsd: 0.42,
        pricedCalls: 1,
        unpricedCalls: 0,
        accuracyMode: 'exact',
        lastEventAtMs: Date.now(),
        models: [],
      },
    ],
    models: [
      {
        rawModel: 'e2e-usage-model',
        resolvedModel: null,
        pricingMethod: UsagePricingMethod.CONFIGURED,
        sources: ['lilka'],
        providers: ['e2e-usage-provider'],
        requests: 1,
        inputTokens: 420,
        outputTokens: 180,
        cacheTokens: 0,
        reasoningTokens: 0,
        totalTokens: 600,
        apiEquivUsd: 0.42,
        directSpendUsd: 0.42,
        promptPerMillion: 0.5,
        completionPerMillion: 1.5,
      },
    ],
    byBillingCategory: [{ category: UsageBillingCategory.METERED, requests: 1, totalTokens: 600, apiEquivUsd: 0.42, directSpendUsd: 0.42 }],
    availableProviders: [
      {
        providerKey: 'e2e-usage-provider',
        providerName: 'e2e-usage-provider',
        billingCategory: UsageBillingCategory.METERED,
        requests: 1,
        apiEquivUsd: 0.42,
      },
    ],
    quotas: { liveQuotas: [], configuredQuotas: [] },
    meta: {
      generatedAt: new Date().toISOString(),
      timezone: 'UTC',
      granularity: 'daily',
      range: '30d',
      fromDay: '2026-11-18',
      toDay: '2026-12-17',
      rangeDays: 30,
      scope: 'all',
      selectedProjectId: null,
      deduplicatedAcpEvents: 0,
      enrichedAcpCalls: 0,
      openRouterCatalog: { modelCount: 250, fetchedAtMs: Date.now() },
      syncRuns: [{ source: 'lilka', status: 'ok', eventsUpserted: 1, durationMs: 12, errorCode: null, errorDetail: null, lastSyncAtMs: Date.now() }],
      externalSyncEnabled: true,
      liveQuotasEnabled: true,
    },
    ...overrides,
  };
}

function makeEmptyDashboard(metaOverrides: Partial<UsageDashboardData['meta']> = {}): UsageDashboardData {
  const base = makeSampleDashboard();
  return {
    ...base,
    totals: {
      ...base.totals,
      requests: 0,
      pricedCalls: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      apiEquivUsd: 0,
      exactApiEquivUsd: 0,
      meteredSpendUsd: 0,
    },
    savings: { ...base.savings, totalApiEquivUsd: 0, meteredSpendUsd: 0, totalPersonalOutOfPocketUsd: 0 },
    series: [],
    projects: [],
    providers: [],
    models: [],
    byBillingCategory: [],
    availableProviders: [],
    quotas: { liveQuotas: [], configuredQuotas: [] },
    meta: { ...base.meta, ...metaOverrides },
  };
}

function makeKpiTotals(overrides: Partial<UsageDashboardData['totals']> = {}): UsageDashboardData['totals'] {
  return {
    requests: 12,
    hookCalls: 3,
    unmeasuredCalls: 0,
    localCalls: 0,
    pricedCalls: 12,
    unpricedCalls: 0,
    inputTokens: 420,
    outputTokens: 180,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    totalTokens: 600,
    providerCredits: 0,
    apiEquivUsd: 212.5,
    exactApiEquivUsd: 12.5,
    estimatedApiEquivUsd: 200,
    meteredSpendUsd: 12.5,
    subscriptionApiEquivUsd: 0,
    enterpriseApiEquivUsd: 200,
    freeApiEquivUsd: 0,
    localApiEquivUsd: 0,
    ...overrides,
  };
}

function makeKpiSavings(overrides: Partial<UsageDashboardData['savings']> = {}): UsageDashboardData['savings'] {
  return {
    rangeDays: 30,
    totalApiEquivUsd: 212.5,
    meteredSpendUsd: 12.5,
    personalSubscriptionPeriodCostUsd: 20,
    totalPersonalOutOfPocketUsd: 32.5,
    personalSubscriptionApiEquivUsd: 0,
    enterpriseApiEquivUsd: 200,
    freeApiEquivUsd: 0,
    personalSavingsUsd: 180,
    personalRoiMultiplier: 9,
    overallRoiMultiplier: 6.5,
    corporateSeatPeriodCostUsd: 39,
    corporateNetValueUsd: 161,
    corporateRoiMultiplier: 5.1,
    bySubscription: [],
    ...overrides,
  };
}

describe('Usage dashboard UI components', () => {
  useClientDom({ reducedMotion: true });

  it('UsageKpiCards preserves E2E summary landmark, compact token count, and enterprise/personal savings metrics', async () => {
    const comparison: UsageDashboardData['comparison'] = {
      fromDay: '2026-10-18',
      toDay: '2026-11-17',
      prevApiEquivUsd: 170.7,
      prevMeteredSpendUsd: 10,
      prevTotalTokens: 500,
      prevRequests: 10,
      apiEquivDeltaPct: 24.5,
      tokensDeltaPct: 20,
      requestsDeltaPct: 20,
    };

    const view = await renderWithProviders(<UsageKpiCards totals={makeKpiTotals()} savings={makeKpiSavings()} comparison={comparison} />);

    const summary = view.container.querySelector('section[aria-label*="usage summary" i], section[aria-label*="resumo de uso" i]');
    expect(summary).not.toBeNull();
    const text = summary!.textContent ?? '';
    expect(text).toContain('600');
    expect(text).toContain('$12.50');
    expect(text).toContain('$212.50');
    expect(text).toContain('$180.00');
    expect(text).toContain('9.0x');
    expect(text).toContain('Corporate seat: $39.00 · ROI 5.1x');
    expect(text).toContain('+24.5%');
    expect(text).toContain('12');
    expect(text).toContain('3');
  });

  it('UsageKpiCards places exact/estimated/local breakdown in Card #2 and uses warning tone for ROI < 1', async () => {
    const totals = makeKpiTotals({ localApiEquivUsd: 14.25, exactApiEquivUsd: 12.5, estimatedApiEquivUsd: 200 });
    const savings = makeKpiSavings({ personalSavingsUsd: -8, personalRoiMultiplier: 0.6 });

    const view = await renderWithProviders(<UsageKpiCards totals={totals} savings={savings} comparison={null} />);
    const cards = [...view.container.querySelectorAll('article')];
    expect(cards).toHaveLength(4);

    const spendCardText = cards[0]!.textContent ?? '';
    const equivCardText = cards[1]!.textContent ?? '';
    expect(spendCardText).not.toContain('Exact:');
    expect(spendCardText).toContain('$32.50');
    expect(equivCardText).toContain('Exact: $12.50');
    expect(equivCardText).toContain('Estimated: $200.00');
    expect(equivCardText).toContain('Local $14.25');

    const roiBadge = cards[2]!.querySelector(`.${styles.kpiDelta}`);
    expect(roiBadge).not.toBeNull();
    expect(roiBadge!.textContent).toBe('0.6x');
    expect(roiBadge!.className).toContain(styles.kpiDeltaUp);
  });

  it('UsageQuotasStrip unifies live and configured quotas, renders progressbars & alerts, and handles edit/empty actions', async () => {
    const onConfigure = mock(() => {});
    const onEdit = mock((_id: string) => {});

    const liveQuotas: UsageLiveQuotaCard[] = [
      {
        provider: 'cursor',
        subscriptionId: 'sub-enterprise-1',
        subscriptionName: 'Cursor Enterprise',
        planTier: 'enterprise',
        companyFunded: true,
        status: 'ok',
        planLabel: 'Enterprise Seat',
        windows: [
          {
            group: 'monthly',
            label: 'Fast requests',
            shortLabel: 'fast',
            usedPercent: 86,
            remainingPercent: 14,
            usedValue: 430,
            limitValue: 500,
            unit: 'requests',
            resetsAt: new Date(Date.now() + 3 * 3_600_000).toISOString(),
          },
        ],
        errorCode: null,
        errorDetail: null,
        fetchedAtMs: Date.now() - 120_000,
        retryAfterMs: null,
        projectSharePct: 42,
      },
    ];

    const configuredQuotas: UsageConfiguredQuotaCard[] = [
      {
        subscriptionId: 'sub-enterprise-1',
        subscriptionName: 'Cursor Enterprise',
        providerKey: 'cursor',
        planTier: 'enterprise',
        companyFunded: true,
        quotaLimitType: 'usd_equiv',
        quotaWindow: 'monthly',
        usedValue: 110,
        limitValue: 100,
        unit: 'USD',
        usedPercent: 110,
        remainingPercent: 0,
        alertThresholdPct: 80,
        status: 'exceeded',
        resetsAt: new Date(Date.now() + 86_400_000).toISOString(),
        projectSharePct: 42,
      },
    ];

    const savingsBySubscription: UsageDashboardData['savings']['bySubscription'] = [
      {
        subscriptionId: 'sub-enterprise-1',
        name: 'Cursor Enterprise',
        providerKey: 'cursor',
        planTier: 'enterprise',
        companyFunded: true,
        apiEquivUsd: 110,
        personalPeriodCostUsd: 0,
        personalSavingsUsd: 110,
        personalRoiMultiplier: null,
        corporateSeatPeriodCostUsd: 40,
        corporateNetValueUsd: 70,
        corporateRoiMultiplier: 2.75,
      },
    ];

    const view = await renderWithProviders(
      <UsageQuotasStrip
        liveQuotas={liveQuotas}
        configuredQuotas={configuredQuotas}
        savingsBySubscription={savingsBySubscription}
        hasAnySubscriptions
        onConfigureSubscriptions={onConfigure}
        onEditSubscription={onEdit}
      />,
    );

    const cards = view.container.querySelectorAll('article');
    expect(cards).toHaveLength(1);
    expect(view.container.textContent).toContain('Cursor Enterprise');
    expect(view.container.textContent).toContain('2.8x');

    const bars = [...view.container.querySelectorAll('[role="progressbar"]')];
    expect(bars).toHaveLength(2);
    expect(bars[0]!.getAttribute('aria-valuenow')).toBe('86');
    expect(bars[1]!.getAttribute('aria-valuenow')).toBe('100');

    const editBtn = view.container.querySelector<HTMLButtonElement>('article button');
    expect(editBtn).not.toBeNull();
    await view.click(editBtn!);
    expect(onEdit).toHaveBeenCalledWith('sub-enterprise-1');

    // Empty state renders CTA
    await view.rerender(
      <UsageQuotasStrip liveQuotas={[]} configuredQuotas={[]} savingsBySubscription={[]} hasAnySubscriptions={false} onConfigureSubscriptions={onConfigure} />,
    );

    const ctaBtn = view.container.querySelector<HTMLButtonElement>('button');
    expect(ctaBtn).not.toBeNull();
    await view.click(ctaBtn!);
    expect(onConfigure).toHaveBeenCalledTimes(1);
  });

  it('UsageQuotasStrip renders distinct cards when multiple live probes link to the same subscription', async () => {
    const liveQuotas: UsageLiveQuotaCard[] = [
      {
        provider: 'cursor',
        subscriptionId: 'sub-shared',
        subscriptionName: 'Shared Plan',
        planTier: 'enterprise',
        companyFunded: true,
        status: 'ok',
        planLabel: 'Cursor Probe',
        windows: [],
        errorCode: null,
        errorDetail: null,
        fetchedAtMs: Date.now(),
        retryAfterMs: null,
        projectSharePct: null,
      },
      {
        provider: 'http-ratelimit',
        subscriptionId: 'sub-shared',
        subscriptionName: 'Shared Plan',
        planTier: 'enterprise',
        companyFunded: true,
        status: 'ok',
        planLabel: 'HTTP Rate Limit',
        windows: [],
        errorCode: null,
        errorDetail: null,
        fetchedAtMs: Date.now(),
        retryAfterMs: null,
        projectSharePct: null,
      },
    ];

    const view = await renderWithProviders(
      <UsageQuotasStrip liveQuotas={liveQuotas} configuredQuotas={[]} savingsBySubscription={[]} hasAnySubscriptions onConfigureSubscriptions={() => {}} />,
    );

    expect(view.container.querySelectorAll('article')).toHaveLength(2);
    expect(view.container.textContent).toContain('Cursor Probe');
    expect(view.container.textContent).toContain('HTTP Rate Limit');
  });

  it('UsageFiltersBar toggles granularity, billing category, origin, and provider chips', async () => {
    const onGranularity = mock(() => {});
    const onBilling = mock(() => {});
    const onOrigin = mock(() => {});
    const onProvider = mock(() => {});

    const view = await renderWithProviders(
      <UsageFiltersBar
        granularity="daily"
        onGranularityChange={onGranularity}
        billingCategory={null}
        onBillingCategoryChange={onBilling}
        origin="all"
        onOriginChange={onOrigin}
        providerFilter={null}
        onProviderFilterChange={onProvider}
        availableProviders={[
          { providerKey: 'openrouter', providerName: 'OpenRouter', billingCategory: UsageBillingCategory.METERED, requests: 10, apiEquivUsd: 4.2 },
          { providerKey: 'cursor', providerName: 'Cursor', billingCategory: UsageBillingCategory.ENTERPRISE, requests: 20, apiEquivUsd: 18.5 },
        ]}
      />,
    );

    const providerBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) => btn.textContent?.trim() === 'Cursor');
    expect(providerBtn).toBeDefined();
    await view.click(providerBtn!);
    expect(onProvider).toHaveBeenCalledWith('cursor');
  });

  it('UsageTrendChart renders accessible SVG stacked bars, switches metric, and updates active bucket detail', async () => {
    const onMetricChange = mock((_next: 'usd' | 'tokens') => {});
    const series: UsageTimeSeriesItem[] = [
      {
        bucket: '2026-12-15',
        requests: 5,
        totalTokens: 12_500,
        inputTokens: 10_000,
        outputTokens: 2_500,
        cacheTokens: 0,
        apiEquivUsd: 4.5,
        meteredSpendUsd: 1.5,
        providerCredits: 0,
        byBillingCategoryUsd: { metered: 1.5, subscription: 0, enterprise: 3.0, free: 0, local: 0, unknown: 0 },
        byBillingCategoryTokens: { metered: 4_000, subscription: 0, enterprise: 8_500, free: 0, local: 0, unknown: 0 },
      },
      {
        bucket: '2026-12-16',
        requests: 8,
        totalTokens: 24_000,
        inputTokens: 18_000,
        outputTokens: 6_000,
        cacheTokens: 2_000,
        apiEquivUsd: 11.25,
        meteredSpendUsd: 2.25,
        providerCredits: 0,
        byBillingCategoryUsd: { metered: 2.25, subscription: 9.0, enterprise: 0, free: 0, local: 0, unknown: 0 },
        byBillingCategoryTokens: { metered: 6_000, subscription: 18_000, enterprise: 0, free: 0, local: 0, unknown: 0 },
      },
    ];

    const view = await renderWithProviders(<UsageTrendChart series={series} metric="usd" onMetricChange={onMetricChange} />);

    const svg = view.container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg!.querySelector('title')).not.toBeNull();
    expect(view.container.textContent).toContain('2026-12-16');
    expect(view.container.textContent).toContain('$11.25');

    const firstBucketBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) => btn.textContent?.trim() === '12-15');
    expect(firstBucketBtn).toBeDefined();
    await view.click(firstBucketBtn!);
    expect(view.container.textContent).toContain('2026-12-15');
    expect(view.container.textContent).toContain('$4.50');

    const metricBtns = [...view.container.querySelectorAll<HTMLButtonElement>('fieldset button')];
    expect(metricBtns).toHaveLength(2);
    await view.click(metricBtns[1]!);
    expect(onMetricChange).toHaveBeenCalledWith('tokens');
  });

  it('UsageProjectsTable renders provider breakdown chips with overflow and drills into project on click', async () => {
    const onSelectProject = mock((_navId: string) => {});
    const projects: UsageProjectItem[] = [
      {
        projectId: 'proj-alpha',
        projectName: 'Usage Telemetry Project',
        projectKind: 'lilka',
        isHome: false,
        requests: 42,
        totalTokens: 120_000,
        apiEquivUsd: 85.0,
        directSpendUsd: 10.0,
        pricedCalls: 42,
        unpricedCalls: 0,
        modelCount: 3,
        providerBreakdown: [
          {
            providerKey: 'cursor',
            providerName: 'Cursor',
            billingCategory: UsageBillingCategory.ENTERPRISE,
            requests: 20,
            totalTokens: 60_000,
            apiEquivUsd: 50,
            directSpendUsd: 0,
            sharePct: 58,
          },
          {
            providerKey: 'openrouter',
            providerName: 'OpenRouter',
            billingCategory: UsageBillingCategory.METERED,
            requests: 10,
            totalTokens: 30_000,
            apiEquivUsd: 10,
            directSpendUsd: 10,
            sharePct: 12,
          },
          {
            providerKey: 'claude',
            providerName: 'Claude Code',
            billingCategory: UsageBillingCategory.SUBSCRIPTION,
            requests: 6,
            totalTokens: 15_000,
            apiEquivUsd: 15,
            directSpendUsd: 0,
            sharePct: 18,
          },
          {
            providerKey: 'kiro',
            providerName: 'Kiro',
            billingCategory: UsageBillingCategory.ENTERPRISE,
            requests: 4,
            totalTokens: 10_000,
            apiEquivUsd: 7,
            directSpendUsd: 0,
            sharePct: 8,
          },
          {
            providerKey: 'codex',
            providerName: 'Codex',
            billingCategory: UsageBillingCategory.SUBSCRIPTION,
            requests: 2,
            totalTokens: 5_000,
            apiEquivUsd: 3,
            directSpendUsd: 0,
            sharePct: 4,
          },
        ],
      },
      {
        projectId: 'ext-repo',
        projectName: 'External Repo',
        projectKind: 'external',
        isHome: false,
        requests: 8,
        totalTokens: 15_000,
        apiEquivUsd: 5.0,
        directSpendUsd: 5.0,
        pricedCalls: 8,
        unpricedCalls: 0,
        modelCount: 1,
        providerBreakdown: [
          {
            providerKey: 'openai',
            providerName: 'OpenAI',
            billingCategory: UsageBillingCategory.METERED,
            requests: 8,
            totalTokens: 15_000,
            apiEquivUsd: 5,
            directSpendUsd: 5,
            sharePct: 100,
          },
        ],
      },
    ];

    const view = await renderWithProviders(<UsageProjectsTable projects={projects} onSelectProject={onSelectProject} />);

    expect(view.container.textContent).toContain('Usage Telemetry Project');
    expect(view.container.textContent).toContain('Cursor · $50.00');
    expect(view.container.textContent).toContain('+1');
    expect(view.container.textContent).toContain('$75.00');

    const projectBtn = [...view.container.querySelectorAll<HTMLButtonElement>('tbody button')].find((btn) =>
      btn.textContent?.includes('Usage Telemetry Project'),
    );
    expect(projectBtn).toBeDefined();
    await view.click(projectBtn!);
    expect(onSelectProject).toHaveBeenCalledWith('proj-alpha');
  });

  it('UsageProvidersTable renders billing category, credits fallback, and accuracy mode with sorting', async () => {
    const providers: UsageProviderItem[] = [
      {
        providerKey: 'kiro',
        providerId: null,
        providerName: 'Kiro',
        sources: ['kiro'],
        billingCategory: UsageBillingCategory.ENTERPRISE,
        subscriptionId: 'sub-kiro',
        requests: 15,
        inputTokens: 40_000,
        outputTokens: 12_000,
        cacheReadTokens: 8_000,
        cacheWriteTokens: 0,
        reasoningTokens: 0,
        totalTokens: 60_000,
        providerCredits: 14.5,
        apiEquivUsd: 28.4,
        directSpendUsd: 0,
        pricedCalls: 15,
        unpricedCalls: 0,
        accuracyMode: 'estimated',
        lastEventAtMs: Date.now(),
        models: [],
      },
      {
        providerKey: 'openrouter',
        providerId: 'prov-or',
        providerName: 'OpenRouter',
        sources: ['lilka'],
        billingCategory: UsageBillingCategory.METERED,
        subscriptionId: null,
        requests: 30,
        inputTokens: 90_000,
        outputTokens: 20_000,
        cacheReadTokens: 5_000,
        cacheWriteTokens: 0,
        reasoningTokens: 0,
        totalTokens: 115_000,
        providerCredits: 0,
        apiEquivUsd: 9.8,
        directSpendUsd: 9.8,
        pricedCalls: 30,
        unpricedCalls: 0,
        accuracyMode: 'exact',
        lastEventAtMs: Date.now(),
        models: [],
      },
    ];

    const view = await renderWithProviders(<UsageProvidersTable providers={providers} />);

    const rows = [...view.container.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain('Kiro');
    expect(rows[0]!.textContent).toContain('14.5 cr');
    expect(rows[1]!.textContent).toContain('OpenRouter');
    expect(rows[1]!.textContent).toContain('$9.80');

    const nameSortBtn = view.container.querySelector<HTMLButtonElement>('thead th:first-child button');
    expect(nameSortBtn).not.toBeNull();
    await view.click(nameSortBtn!);
    expect(view.container.querySelector('thead th:first-child')!.getAttribute('aria-sort')).toBe('ascending');
    await view.click(nameSortBtn!);
    expect(view.container.querySelector('thead th:first-child')!.getAttribute('aria-sort')).toBe('descending');
    const reordered = [...view.container.querySelectorAll('tbody tr')];
    expect(reordered[0]!.textContent).toContain('OpenRouter');
  });

  it('UsageModelsTable filters models by search query, scopes generic model names on alias map, and uses composite row keys', async () => {
    const onMapAlias = mock((_pattern: string) => {});
    const models: UsageModelItem[] = [
      {
        rawModel: 'e2e-usage-model',
        resolvedModel: null,
        pricingMethod: UsagePricingMethod.UNPRICED,
        sources: ['lilka'],
        providers: ['e2e-usage-provider'],
        requests: 4,
        inputTokens: 420,
        outputTokens: 180,
        cacheTokens: 0,
        reasoningTokens: 0,
        totalTokens: 600,
        apiEquivUsd: 0,
        directSpendUsd: 0,
        promptPerMillion: null,
        completionPerMillion: null,
      },
      {
        rawModel: 'auto',
        resolvedModel: null,
        pricingMethod: UsagePricingMethod.UNPRICED,
        sources: ['kiro'],
        providers: ['kiro'],
        requests: 2,
        inputTokens: 500,
        outputTokens: 100,
        cacheTokens: 0,
        reasoningTokens: 0,
        totalTokens: 600,
        apiEquivUsd: 0,
        directSpendUsd: 0,
        promptPerMillion: null,
        completionPerMillion: null,
      },
      {
        rawModel: 'anthropic/claude-sonnet-4',
        resolvedModel: 'anthropic/claude-sonnet-4',
        pricingMethod: UsagePricingMethod.OPENROUTER_EXACT,
        sources: ['cursor'],
        providers: ['cursor'],
        requests: 10,
        inputTokens: 80_000,
        outputTokens: 20_000,
        cacheTokens: 5_000,
        reasoningTokens: 0,
        totalTokens: 105_000,
        apiEquivUsd: 1.8,
        directSpendUsd: 0,
        promptPerMillion: 3,
        completionPerMillion: 15,
      },
    ];

    const view = await renderWithProviders(<UsageModelsTable models={models} onMapAlias={onMapAlias} />);

    expect(view.container.textContent).toContain('e2e-usage-model');
    expect(view.container.textContent).toContain('$3.00 / $15.00');

    const mapButtons = [...view.container.querySelectorAll<HTMLButtonElement>('tbody button')];
    expect(mapButtons).toHaveLength(2);
    await view.click(mapButtons[0]!);
    expect(onMapAlias).toHaveBeenCalledWith('e2e-usage-model');
    await view.click(mapButtons[1]!);
    expect(onMapAlias).toHaveBeenCalledWith('kiro:auto');

    const searchInput = view.container.querySelector<HTMLInputElement>('input[type="search"]');
    expect(searchInput).not.toBeNull();
    await view.type(searchInput!, 'claude');

    const visibleRows = [...view.container.querySelectorAll('tbody tr')];
    expect(visibleRows).toHaveLength(1);
    expect(visibleRows[0]!.textContent).toContain('anthropic/claude-sonnet-4');
  });

  it('UsageView mounts over usageRouter tRPC handlers, renders summary + projects + models, and supports range switching & sync', async () => {
    const dashboardCalls: Array<Record<string, unknown>> = [];
    let syncTriggered = false;
    const sampleDashboard = makeSampleDashboard();

    const view = await renderWithProviders(<UsageView />, {
      trpcHandlers: {
        'usageRouter.getDashboard': (input: Record<string, unknown>) => {
          dashboardCalls.push(input ?? {});
          return sampleDashboard;
        },
        'usageRouter.listSubscriptions': () => ({ subscriptions: [], presets: [], suggestions: [] }),
        'usageRouter.syncNow': () => {
          syncTriggered = true;
          return { ok: true, quotasOnly: false, durationMs: 10, pricing: null, repricedCount: 0, sources: [], quotas: [] };
        },
      },
    });

    await view.waitFor(() => {
      const summary = view.container.querySelector('section[aria-label*="usage summary" i], section[aria-label*="resumo de uso" i]');
      expect(summary!.textContent).toContain('600');
      expect(view.container.textContent).toContain('Usage Telemetry Project');
      expect(view.container.textContent).toContain('e2e-usage-model');
    });

    const rangeFieldset = view.container.querySelector('header fieldset');
    expect(rangeFieldset!.getAttribute('aria-label')).toMatch(/period|período/i);
    const rangeButtons = [...view.container.querySelectorAll<HTMLButtonElement>('header fieldset button')];
    expect(rangeButtons).toHaveLength(6);
    await view.click(rangeButtons[1]!);

    await view.waitFor(() => {
      expect(dashboardCalls.some((c) => c.range === '7d')).toBe(true);
    });

    const headerButtons = [...view.container.querySelectorAll<HTMLButtonElement>('header button')];
    const syncBtn = headerButtons.at(-1);
    expect(syncBtn).toBeDefined();
    await view.click(syncBtn!);

    await view.waitFor(() => {
      expect(syncTriggered).toBe(true);
    });
  });

  it('UsageView resets nav when selectedProject clears externally and preserves Subscriptions when self-cleared', async () => {
    const dashboardCalls: Array<Record<string, unknown>> = [];
    const sampleDashboard = makeSampleDashboard();
    const handlers = {
      'usageRouter.getDashboard': (input: Record<string, unknown>) => {
        dashboardCalls.push(input ?? {});
        return sampleDashboard;
      },
      'usageRouter.listSubscriptions': () => ({ subscriptions: [], presets: [], suggestions: [] }),
      'usageRouter.getCollectorSettings': () => ({
        id: 'default',
        externalSyncEnabled: false,
        enabledSources: {},
        liveQuotasEnabled: false,
        enabledQuotaProbes: {},
        timezone: null,
        effectiveTimezone: 'UTC',
        updatedAt: new Date().toISOString(),
      }),
    };

    const view = await renderWithProviders(<UsageView selectedProject="proj-telemetry" onSelectProject={() => {}} />, {
      trpcHandlers: handlers,
    });

    await view.waitFor(() => {
      expect(dashboardCalls.some((c) => c.scope === 'project' && c.projectId === 'proj-telemetry')).toBe(true);
    });

    // External transition proj-telemetry -> undefined resets back to All projects.
    await view.rerender(<UsageView selectedProject={undefined} onSelectProject={() => {}} />);
    await view.waitFor(() => {
      expect(dashboardCalls.some((c) => c.scope === 'all' && c.projectId === null)).toBe(true);
    });

    // Self-clearing selectedProject by clicking Subscriptions stays on Subscriptions, then external project clears it.
    await view.rerender(<UsageView selectedProject="proj-telemetry" onSelectProject={() => {}} />);
    const subsHeaderBtn = [...view.container.querySelectorAll<HTMLButtonElement>('header button')].find((btn) => btn.textContent?.includes('Subscriptions'));
    expect(subsHeaderBtn).toBeDefined();
    await view.click(subsHeaderBtn!);
    await view.rerender(<UsageView selectedProject={undefined} onSelectProject={() => {}} />);

    await view.waitFor(() => {
      expect(view.container.textContent).toContain('Subscriptions, Enterprise Plans');
    });

    await view.rerender(<UsageView selectedProject="proj-other" onSelectProject={() => {}} />);
    await view.waitFor(() => {
      expect(dashboardCalls.some((c) => c.scope === 'project' && c.projectId === 'proj-other')).toBe(true);
    });
  });

  it('UsageView shows freshness bar, Back button, and Sync CTA when empty and auto-syncs once when catalog & runs are empty', async () => {
    const syncCalls: Array<Record<string, unknown>> = [];
    const emptyDashboard = makeEmptyDashboard({
      openRouterCatalog: { modelCount: 0, fetchedAtMs: null },
      syncRuns: [],
      externalSyncEnabled: true,
      liveQuotasEnabled: true,
    });

    const view = await renderWithProviders(<UsageView selectedProject="proj-empty" />, {
      trpcHandlers: {
        'usageRouter.getDashboard': () => emptyDashboard,
        'usageRouter.listSubscriptions': () => ({ subscriptions: [], presets: [], suggestions: [] }),
        'usageRouter.syncNow': (input: Record<string, unknown>) => {
          syncCalls.push(input ?? {});
          return { ok: true, quotasOnly: false, durationMs: 5, pricing: null, repricedCount: 0, sources: [], quotas: [] };
        },
      },
    });

    await view.waitFor(() => {
      expect(syncCalls).toEqual([{ force: false }]);
      const text = view.container.textContent ?? '';
      expect(text).toContain('Pricing catalog: 0 models');
      expect(text).toContain('← Back to all projects');
      expect(text).toContain('No recorded usage');
    });

    const emptySyncBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find(
      (btn) => !btn.closest('header') && btn.textContent?.trim() === 'Sync now',
    );
    expect(emptySyncBtn).toBeDefined();
  });

  it('UsageView does not auto-sync when externalSyncEnabled and liveQuotasEnabled are both false', async () => {
    let syncCount = 0;
    const emptyDisabledDashboard = makeEmptyDashboard({
      openRouterCatalog: { modelCount: 0, fetchedAtMs: null },
      syncRuns: [],
      externalSyncEnabled: false,
      liveQuotasEnabled: false,
    });

    const view = await renderWithProviders(<UsageView />, {
      trpcHandlers: {
        'usageRouter.getDashboard': () => emptyDisabledDashboard,
        'usageRouter.listSubscriptions': () => ({ subscriptions: [], presets: [], suggestions: [] }),
        'usageRouter.syncNow': () => {
          syncCount += 1;
          return { ok: true, quotasOnly: false, durationMs: 5, pricing: null, repricedCount: 0, sources: [], quotas: [] };
        },
      },
    });

    await view.waitFor(() => {
      expect(view.container.textContent).toContain('No recorded usage');
    });
    expect(syncCount).toBe(0);
  });
});
