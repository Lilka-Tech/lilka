import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { UsageKpiCards } from '@/client/lilka/features/usage/components/UsageKpiCards';
import { UsageProvidersTable } from '@/client/lilka/features/usage/components/UsageProvidersTable';
import { UsageTopBar } from '@/client/lilka/features/usage/components/UsageTopBar';
import { UsageTrendChart } from '@/client/lilka/features/usage/components/UsageTrendChart';
import { UsageView } from '@/client/lilka/features/usage/UsageView';
import type { UsageDashboardData, UsageProviderItem, UsageTimeSeriesItem } from '@/client/lilka/features/usage/usageFormatters';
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
        providerBreakdown: [],
      },
      {
        projectId: 'external:/Users/dev/src',
        projectName: 'src',
        projectKind: 'external',
        isHome: false,
        requests: 2,
        totalTokens: 1200,
        apiEquivUsd: 0.5,
        directSpendUsd: 0,
        pricedCalls: 2,
        unpricedCalls: 0,
        modelCount: 1,
        providerBreakdown: [],
      },
      {
        projectId: 'external:/Users/dev/notes',
        projectName: 'notes',
        projectKind: 'external',
        isHome: false,
        requests: 3,
        totalTokens: 900,
        apiEquivUsd: 0.3,
        directSpendUsd: 0,
        pricedCalls: 3,
        unpricedCalls: 0,
        modelCount: 1,
        providerBreakdown: [],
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

describe('Usage dashboard UI components', () => {
  useClientDom({ reducedMotion: true });

  beforeEach(() => {
    localStorage.clear();
  });

  it('UsageKpiCards renders 3 clean KPI cards (Spend, API Equivalent, Tokens) without giant delta badges', async () => {
    const sample = makeSampleDashboard({
      totals: {
        ...makeSampleDashboard().totals,
        requests: 12,
        totalTokens: 600,
        meteredSpendUsd: 12.5,
        apiEquivUsd: 212.5,
      },
      savings: {
        ...makeSampleDashboard().savings,
        personalSubscriptionPeriodCostUsd: 20,
        totalPersonalOutOfPocketUsd: 32.5,
        personalSavingsUsd: 180,
        personalRoiMultiplier: 9,
      },
    });

    const view = await renderWithProviders(<UsageKpiCards totals={sample.totals} savings={sample.savings} />);

    const summary = view.container.querySelector('section[aria-label*="usage summary" i], section[aria-label*="resumo de uso" i]');
    expect(summary).not.toBeNull();
    const cards = [...summary!.querySelectorAll('article')];
    expect(cards).toHaveLength(3);

    expect(cards[0]!.textContent).toContain('Spend');
    expect(cards[0]!.textContent).toContain('$12.50');
    expect(cards[0]!.textContent).toContain('+$20.00 plans · $32.50 total');

    expect(cards[1]!.textContent).toContain('API Equivalent');
    expect(cards[1]!.textContent).toContain('$212.50');
    expect(cards[1]!.textContent).toContain('Est. savings $180.00');

    expect(cards[2]!.textContent).toContain('Tokens');
    expect(cards[2]!.textContent).toContain('600');
    expect(cards[2]!.textContent).toContain('12 calls');
    expect(summary!.textContent).not.toContain('%');
  });

  it('UsageTopBar switches scope/period and provides an actionable sync warning popover with Retry and Dismiss', async () => {
    const onSelectScope = mock(() => {});
    const onSelectRange = mock(() => {});
    const onSyncNow = mock(() => {});
    const onRetrySource = mock(() => {});
    const onDismissWarning = mock(() => {});
    const onDismissAll = mock(() => {});

    const view = await renderWithProviders(
      <UsageTopBar
        scope="global"
        onSelectScope={onSelectScope}
        range="30d"
        onSelectRange={onSelectRange}
        isSyncPending={false}
        retryingSource={null}
        latestSyncMs={Date.now() - 60_000}
        warnings={[
          {
            source: 'cursor',
            status: 'error',
            eventsUpserted: 0,
            durationMs: 25,
            errorCode: 'AUTH_EXPIRED',
            errorDetail: 'Cursor session expired',
            lastSyncAtMs: 1_750_000_000_000,
          },
        ]}
        onSyncNow={onSyncNow}
        onRetrySource={onRetrySource}
        onDismissWarning={onDismissWarning}
        onDismissAllWarnings={onDismissAll}
      />,
    );

    const scopeButtons = [...view.container.querySelectorAll<HTMLButtonElement>('fieldset[aria-label="Usage scope"] button')];
    expect(scopeButtons.map((b) => b.textContent?.trim())).toEqual(['Global', 'Lilka', 'Other']);
    await view.click(scopeButtons[1]!);
    expect(onSelectScope).toHaveBeenCalledWith('lilka');

    const rangeButtons = [...view.container.querySelectorAll<HTMLButtonElement>('fieldset[aria-label="Usage period"] button')];
    expect(rangeButtons.map((b) => b.textContent?.trim())).toEqual(['7d', '30d', '90d', 'Month', 'All']);
    await view.click(rangeButtons[0]!);
    expect(onSelectRange).toHaveBeenCalledWith('7d');

    const warningTrigger = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('1 warning'));
    expect(warningTrigger).toBeDefined();
    await view.click(warningTrigger!);

    const popover = view.container.querySelector('[role="dialog"]');
    expect(popover).not.toBeNull();
    expect(popover!.textContent).toContain('Cursor');
    expect(popover!.textContent).toContain('Cursor session expired');

    const retryBtn = [...popover!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Retry');
    expect(retryBtn).toBeDefined();
    await view.click(retryBtn!);
    expect(onRetrySource).toHaveBeenCalledWith('cursor');

    const dismissBtn = [...popover!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Dismiss');
    expect(dismissBtn).toBeDefined();
    await view.click(dismissBtn!);
    expect(onDismissWarning).toHaveBeenCalledWith('cursor', 1_750_000_000_000);
  });

  it('UsageTrendChart removes duplicated date button row and shows hover/focus tooltip directly from SVG bar groups', async () => {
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

    // Only the USD | Tokens toggle buttons have visible labels — no duplicated clickable date buttons below the X axis
    const visibleButtons = [...view.container.querySelectorAll<HTMLButtonElement>('button')].filter((b) => Boolean(b.textContent?.trim()));
    expect(visibleButtons.map((b) => b.textContent?.trim())).toEqual(['USD', 'Tokens']);

    // Hover/click directly on the first overlaid bar column shows the tooltip
    const barColumns = [...view.container.querySelectorAll<HTMLButtonElement>('button[data-chart-bar]')];
    expect(barColumns).toHaveLength(2);
    expect(view.container.querySelector('[role="status"]')).toBeNull();

    await view.click(barColumns[0]!);
    const tooltip = view.container.querySelector('[role="status"]');
    expect(tooltip).not.toBeNull();
    expect(tooltip!.textContent).toContain('2026-12-15');
    expect(tooltip!.textContent).toContain('$4.50');

    await view.click(visibleButtons[1]!);
    expect(onMetricChange).toHaveBeenCalledWith('tokens');
  });

  it('UsageProvidersTable renders clean 5-column table (Provider, Billing, Calls, Tokens, Value) with sorting and discrete selects', async () => {
    const onProviderFilter = mock(() => {});
    const onOrigin = mock(() => {});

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

    const view = await renderWithProviders(
      <UsageProvidersTable
        providers={providers}
        availableProviders={[
          { providerKey: 'kiro', providerName: 'Kiro', billingCategory: UsageBillingCategory.ENTERPRISE, requests: 15, apiEquivUsd: 28.4 },
          { providerKey: 'openrouter', providerName: 'OpenRouter', billingCategory: UsageBillingCategory.METERED, requests: 30, apiEquivUsd: 9.8 },
        ]}
        providerFilter={null}
        onProviderFilterChange={onProviderFilter}
        origin="all"
        onOriginChange={onOrigin}
      />,
    );

    const headers = [...view.container.querySelectorAll('thead th')].map((th) => th.textContent?.replace(/[▲▼]/g, '').trim());
    expect(headers).toEqual(['Provider', 'Billing', 'Calls', 'Tokens', 'Value']);

    const rows = [...view.container.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain('Kiro');
    expect(rows[0]!.textContent).toContain('$28.40');
    expect(rows[1]!.textContent).toContain('OpenRouter');
    expect(rows[1]!.textContent).toContain('$9.80');

    const nameSortBtn = view.container.querySelector<HTMLButtonElement>('thead th:first-child button');
    await view.click(nameSortBtn!);
    expect(view.container.querySelector('thead th:first-child')!.getAttribute('aria-sort')).toBe('ascending');
    await view.click(nameSortBtn!);
    expect(view.container.querySelector('thead th:first-child')!.getAttribute('aria-sort')).toBe('descending');
    const reordered = [...view.container.querySelectorAll('tbody tr')];
    expect(reordered[0]!.textContent).toContain('OpenRouter');

    const providerSelect = view.container.querySelector<HTMLSelectElement>('select[aria-label="Filter by provider"]');
    expect(providerSelect).not.toBeNull();
    providerSelect!.value = 'kiro';
    providerSelect!.dispatchEvent(new window.Event('change', { bubbles: true }));
    expect(onProviderFilter).toHaveBeenCalledWith('kiro');
  });

  it('UsageView lists configured Lilka projects in sidebar and By project table without noisy external subfolders, switches scopes/periods, and handles actionable sync warnings', async () => {
    const dashboardCalls: Array<Record<string, unknown>> = [];
    const syncCalls: Array<Record<string, unknown>> = [];
    const sampleDashboard = makeSampleDashboard({
      projects: [
        ...makeSampleDashboard().projects,
        {
          projectId: 'proj-zero-usage',
          projectName: 'Paramount',
          projectKind: 'lilka',
          isHome: false,
          requests: 0,
          totalTokens: 0,
          apiEquivUsd: 0,
          directSpendUsd: 0,
          pricedCalls: 0,
          unpricedCalls: 0,
          modelCount: 0,
          providerBreakdown: [],
        },
      ],
      meta: {
        ...makeSampleDashboard().meta,
        syncRuns: [
          { source: 'lilka', status: 'ok', eventsUpserted: 1, durationMs: 12, errorCode: null, errorDetail: null, lastSyncAtMs: 1_750_000_000_000 },
          {
            source: 'kiro',
            status: 'error',
            eventsUpserted: 0,
            durationMs: 40,
            errorCode: 'KIRO_TIMEOUT',
            errorDetail: 'Kiro collector timed out',
            lastSyncAtMs: 1_750_000_000_100,
          },
        ],
      },
    });

    const view = await renderWithProviders(<UsageView />, {
      trpcHandlers: {
        'usageRouter.getDashboard': (input: Record<string, unknown>) => {
          dashboardCalls.push(input ?? {});
          return sampleDashboard;
        },
        'usageRouter.listSubscriptions': () => ({ subscriptions: [], presets: [], suggestions: [] }),
        'usageRouter.syncNow': (input: Record<string, unknown>) => {
          syncCalls.push(input ?? {});
          return { ok: true, quotasOnly: false, durationMs: 10, pricing: null, repricedCount: 0, sources: [], quotas: [] };
        },
      },
    });

    await view.waitFor(() => {
      const navButtons = [...view.container.querySelectorAll<HTMLButtonElement>('nav[data-context-nav] button')];
      expect(navButtons.map((b) => b.getAttribute('aria-label'))).toEqual(['Usage', 'Subscriptions', 'Usage Telemetry Project', 'Paramount']);
      // Subfolders like src / notes must NOT appear in sidebar
      const navText = view.container.querySelector('nav[data-context-nav]')!.textContent ?? '';
      expect(navText).not.toContain('src');
      expect(navText).not.toContain('notes');
      expect(navText).not.toContain('All projects');
      expect(navText).not.toContain('Unassigned');
      // Stale Kiro error (>5m old) triggers one automatic incremental sync to self-heal
      expect(syncCalls.some((c) => c.force === false)).toBe(true);
    });

    // By project table lists all configured projects (including $0.00 projects) and lets user drill into one
    const projectSection = view.container.querySelector('section[aria-label="Usage and cost by project"]');
    expect(projectSection).not.toBeNull();
    expect(projectSection!.textContent).toContain('Usage Telemetry Project');
    expect(projectSection!.textContent).toContain('Paramount');
    const paramountRowBtn = [...projectSection!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Paramount'));
    expect(paramountRowBtn).toBeDefined();
    await view.click(paramountRowBtn!);
    await view.waitFor(() => {
      expect(dashboardCalls.some((c) => c.scope === 'project' && c.projectId === 'proj-zero-usage')).toBe(true);
    });

    // Switch scope Global -> Lilka -> Other (also exits project drill-down)
    const scopeButtons = [...view.container.querySelectorAll<HTMLButtonElement>('fieldset[aria-label="Usage scope"] button')];
    await view.click(scopeButtons[1]!);
    await view.waitFor(() => {
      expect(dashboardCalls.some((c) => c.scope === 'lilka')).toBe(true);
    });
    await view.click(scopeButtons[2]!);
    await view.waitFor(() => {
      expect(dashboardCalls.some((c) => c.scope === 'other')).toBe(true);
    });

    // Switch period to 7d
    const rangeButtons = [...view.container.querySelectorAll<HTMLButtonElement>('fieldset[aria-label="Usage period"] button')];
    expect(rangeButtons).toHaveLength(5);
    await view.click(rangeButtons[0]!);
    await view.waitFor(() => {
      expect(dashboardCalls.some((c) => c.range === '7d')).toBe(true);
    });

    // Open sync warning popover -> Retry -> Dismiss
    const warningBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('1 warning'));
    expect(warningBtn).toBeDefined();
    await view.click(warningBtn!);

    const popover = view.container.querySelector('[role="dialog"]');
    expect(popover).not.toBeNull();
    expect(popover!.textContent).toContain('Kiro');
    expect(popover!.textContent).toContain('Kiro collector timed out');

    const retryBtn = [...popover!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Retry');
    await view.click(retryBtn!);
    await view.waitFor(() => {
      expect(syncCalls.some((c) => c.force === true && c.source === 'kiro')).toBe(true);
    });

    const dismissBtn = [...popover!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Dismiss');
    await view.click(dismissBtn!);
    await view.waitFor(() => {
      const remainingWarningBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('warning'));
      expect(remainingWarningBtn).toBeUndefined();
    });
  });

  it('UsageView switches to Subscriptions via sidebar and preserves selectedProject deep links cleanly', async () => {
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

    const subsNavBtn = view.container.querySelector<HTMLButtonElement>('nav[data-context-nav] button[aria-label="Subscriptions"]');
    expect(subsNavBtn).not.toBeNull();
    await view.click(subsNavBtn!);
    await view.rerender(<UsageView selectedProject={undefined} onSelectProject={() => {}} />);

    await view.waitFor(() => {
      expect(view.container.textContent).toContain('Active subscriptions');
    });
  });

  it('UsageView auto-syncs once when catalog & syncRuns are empty and skips when disabled', async () => {
    const syncCalls: Array<Record<string, unknown>> = [];
    const emptyDashboard = makeEmptyDashboard({
      openRouterCatalog: { modelCount: 0, fetchedAtMs: null },
      syncRuns: [],
      externalSyncEnabled: true,
      liveQuotasEnabled: true,
    });

    const view = await renderWithProviders(<UsageView />, {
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
      expect(view.container.textContent).toContain('No recorded usage');
    });

    let disabledSyncCount = 0;
    const emptyDisabledDashboard = makeEmptyDashboard({
      openRouterCatalog: { modelCount: 0, fetchedAtMs: null },
      syncRuns: [],
      externalSyncEnabled: false,
      liveQuotasEnabled: false,
    });

    const view2 = await renderWithProviders(<UsageView />, {
      trpcHandlers: {
        'usageRouter.getDashboard': () => emptyDisabledDashboard,
        'usageRouter.listSubscriptions': () => ({ subscriptions: [], presets: [], suggestions: [] }),
        'usageRouter.syncNow': () => {
          disabledSyncCount += 1;
          return { ok: true, quotasOnly: false, durationMs: 5, pricing: null, repricedCount: 0, sources: [], quotas: [] };
        },
      },
    });

    await view2.waitFor(() => {
      expect(view2.container.textContent).toContain('No recorded usage');
    });
    expect(disabledSyncCount).toBe(0);
  });
});
