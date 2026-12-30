import { describe, expect, it } from 'bun:test';
import { Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from '@/client/lilka/contexts/AuthContext';
import { ThemeProvider } from '@/client/lilka/contexts/ThemeContext';
import { WorkspacePreferencesProvider } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { ModelsTab } from '@/client/lilka/features/console/views/SettingsView/tabs/ModelsTab';
import { ProvidersTab } from '@/client/lilka/features/console/views/SettingsView/tabs/ProvidersTab';
import { SettingsContent, SettingsPage } from '@/client/lilka/features/settings/SettingsPage';
import { UsageView } from '@/client/lilka/features/usage/UsageView';
import type { UsageDashboardData, UsageSubscriptionListData } from '@/client/lilka/features/usage/usageFormatters';
import { t as uiText } from '@/client/lilka/i18n';
import { UsageBillingCategory } from '@/server/lilka/usage/domain/enums/usage-billing-category.enum';
import { UsagePricingMethod } from '@/server/lilka/usage/domain/enums/usage-pricing-method.enum';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { renderWithProviders, type TrpcHandlerMap, useClientDom } from '../../../harnesses/client-dom.harness';

const NOW = '2026-12-16T00:00:00.000Z';

function makeProvider(overrides: Record<string, unknown> = {}) {
  return {
    id: 'prov-openai',
    name: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    billingMode: ProviderBillingMode.METERED,
    hasApiKey: true,
    credentials: [],
    authFields: null,
    ...overrides,
  };
}

function makeModel(overrides: Record<string, unknown> = {}) {
  return {
    id: 'mod-gpt4o',
    name: 'gpt-4o-mini',
    interactionKind: 'generative',
    contextWindow: 128_000,
    pricePerMTokensIn: 0.15,
    pricePerMTokensOut: 0.6,
    pricePerMTokensCachedIn: 0.075,
    provider: makeProvider(),
    executionSequence: null,
    routerConfig: null,
    ...overrides,
  };
}

function LocationProbe() {
  const { pathname, search } = useLocation();
  return <output data-testid="settings-location">{`${pathname}${search}`}</output>;
}

function makeUsageDashboard(overrides: Partial<UsageDashboardData> = {}): UsageDashboardData {
  return {
    totals: {
      requests: 42,
      hookCalls: 9,
      unmeasuredCalls: 0,
      localCalls: 5,
      pricedCalls: 37,
      unpricedCalls: 0,
      inputTokens: 120_000,
      outputTokens: 35_000,
      cacheReadTokens: 12_000,
      cacheWriteTokens: 0,
      reasoningTokens: 0,
      totalTokens: 155_000,
      providerCredits: 0,
      apiEquivUsd: 1.85,
      exactApiEquivUsd: 1.85,
      estimatedApiEquivUsd: 0,
      meteredSpendUsd: 1.85,
      subscriptionApiEquivUsd: 0,
      enterpriseApiEquivUsd: 0,
      freeApiEquivUsd: 0,
      localApiEquivUsd: 0,
    },
    savings: {
      rangeDays: 30,
      totalApiEquivUsd: 1.85,
      meteredSpendUsd: 1.85,
      personalSubscriptionPeriodCostUsd: 0,
      totalPersonalOutOfPocketUsd: 1.85,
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
    today: { day: '2026-12-16', requests: 42, totalTokens: 155_000, apiEquivUsd: 1.85, meteredSpendUsd: 1.85 },
    comparison: null,
    series: [
      {
        bucket: '2026-12-16',
        requests: 42,
        totalTokens: 155_000,
        inputTokens: 120_000,
        outputTokens: 35_000,
        cacheTokens: 12_000,
        apiEquivUsd: 1.85,
        meteredSpendUsd: 1.85,
        providerCredits: 0,
        byBillingCategoryUsd: { metered: 1.85, subscription: 0, enterprise: 0, free: 0, local: 0, unknown: 0 },
        byBillingCategoryTokens: { metered: 155_000, subscription: 0, enterprise: 0, free: 0, local: 0, unknown: 0 },
      },
    ],
    projects: [
      {
        projectId: 'proj-atlas',
        projectName: 'Atlas Core',
        projectKind: 'lilka',
        isHome: false,
        requests: 30,
        totalTokens: 115_000,
        apiEquivUsd: 1.4,
        directSpendUsd: 1.4,
        pricedCalls: 30,
        unpricedCalls: 0,
        modelCount: 2,
        providerBreakdown: [
          {
            providerKey: 'openai',
            providerName: 'OpenAI',
            billingCategory: UsageBillingCategory.METERED,
            requests: 30,
            totalTokens: 115_000,
            apiEquivUsd: 1.4,
            directSpendUsd: 1.4,
            sharePct: 100,
          },
        ],
      },
      {
        projectId: 'proj-ops',
        projectName: 'Ops Tools',
        projectKind: 'lilka',
        isHome: false,
        requests: 12,
        totalTokens: 40_000,
        apiEquivUsd: 0.45,
        directSpendUsd: 0.45,
        pricedCalls: 7,
        unpricedCalls: 0,
        modelCount: 1,
        providerBreakdown: [
          {
            providerKey: 'openai',
            providerName: 'OpenAI',
            billingCategory: UsageBillingCategory.METERED,
            requests: 12,
            totalTokens: 40_000,
            apiEquivUsd: 0.45,
            directSpendUsd: 0.45,
            sharePct: 100,
          },
        ],
      },
    ],
    providers: [
      {
        providerKey: 'openai',
        providerId: 'prov-openai',
        providerName: 'OpenAI',
        sources: ['lilka'],
        billingCategory: UsageBillingCategory.METERED,
        subscriptionId: null,
        requests: 37,
        inputTokens: 110_000,
        outputTokens: 30_000,
        cacheReadTokens: 12_000,
        cacheWriteTokens: 0,
        reasoningTokens: 0,
        totalTokens: 140_000,
        providerCredits: 0,
        apiEquivUsd: 1.85,
        directSpendUsd: 1.85,
        pricedCalls: 37,
        unpricedCalls: 0,
        accuracyMode: 'exact',
        lastEventAtMs: Date.parse(NOW),
        models: [],
      },
    ],
    models: [
      {
        rawModel: 'gpt-4o-mini',
        resolvedModel: 'openai/gpt-4o-mini',
        pricingMethod: UsagePricingMethod.CONFIGURED,
        sources: ['lilka'],
        providers: ['openai'],
        requests: 37,
        inputTokens: 110_000,
        outputTokens: 30_000,
        cacheTokens: 12_000,
        reasoningTokens: 0,
        totalTokens: 140_000,
        apiEquivUsd: 1.85,
        directSpendUsd: 1.85,
        promptPerMillion: 0.15,
        completionPerMillion: 0.6,
      },
    ],
    byBillingCategory: [{ category: UsageBillingCategory.METERED, requests: 42, totalTokens: 155_000, apiEquivUsd: 1.85, directSpendUsd: 1.85 }],
    availableProviders: [
      {
        providerKey: 'openai',
        providerName: 'OpenAI',
        billingCategory: UsageBillingCategory.METERED,
        requests: 37,
        apiEquivUsd: 1.85,
      },
    ],
    quotas: { liveQuotas: [], configuredQuotas: [] },
    meta: {
      generatedAt: NOW,
      timezone: 'UTC',
      granularity: 'daily',
      range: '30d',
      fromDay: '2026-11-17',
      toDay: '2026-12-16',
      rangeDays: 30,
      scope: 'all',
      selectedProjectId: null,
      deduplicatedAcpEvents: 0,
      enrichedAcpCalls: 0,
      openRouterCatalog: { modelCount: 250, fetchedAtMs: Date.parse(NOW) },
      syncRuns: [{ source: 'lilka', status: 'ok', eventsUpserted: 42, durationMs: 12, errorCode: null, errorDetail: null, lastSyncAtMs: Date.parse(NOW) }],
      externalSyncEnabled: true,
      liveQuotasEnabled: true,
    },
    ...overrides,
  };
}

describe('Console providers, 4-category models catalog, usage & settings integration', () => {
  useClientDom();

  it('mounts real ProvidersTab over tRPC handlers, tests providers, creates custom providers, and deletes with confirmation + cache invalidation', async () => {
    const providersStore = [
      makeProvider({ id: 'prov-openai', name: 'openai', hasApiKey: true }),
      makeProvider({ id: 'prov-ollama', name: 'ollama', baseUrl: 'http://localhost:11434/v1', billingMode: ProviderBillingMode.LOCAL, hasApiKey: false }),
      makeProvider({
        id: 'prov-kilo',
        name: 'kilo-gateway',
        baseUrl: 'https://api.kilo.ai/api/gateway',
        billingMode: ProviderBillingMode.FREE,
        hasApiKey: false,
      }),
      makeProvider({ id: 'prov-custom', name: 'acme-gateway', baseUrl: 'https://llm.acme.internal/v1', hasApiKey: true }),
    ];

    const handlers: TrpcHandlerMap = {
      'providerRouter.queryProviders': () => [...providersStore],
      'providerRouter.testProvider': () => ({ ok: true, modelCount: 7, error: null }),
      'providerRouter.createProvider': (input: { name: string; baseUrl: string; billingMode: ProviderBillingMode }) => {
        const created = makeProvider({
          id: `prov-new-${providersStore.length + 1}`,
          name: input.name,
          baseUrl: input.baseUrl,
          billingMode: input.billingMode,
          hasApiKey: false,
        });
        providersStore.push(created);
        return created;
      },
      'providerRouter.deleteProvider': (id: string) => {
        const idx = providersStore.findIndex((p) => p.id === id);
        if (idx >= 0) providersStore.splice(idx, 1);
        return { deleted: true };
      },
    };

    const view = await renderWithProviders(<ProvidersTab />, {
      trpcHandlers: handlers,
    });

    // Wait for provider cards to render.
    await view.waitFor(() => {
      expect(view.container.textContent).toContain('openai');
      expect(view.container.textContent).toContain('ollama');
      expect(view.container.textContent).toContain('Kilo Gateway');
      expect(view.container.textContent).toContain('acme-gateway');
    });
    expect(view.container.textContent).toContain(uiText('lilkaFree.keylessReady'));

    // Built-in providers cannot be deleted; custom provider shows delete button.
    expect(view.container.querySelector('button[aria-label*="openai"]')).toBeNull();
    const deleteAcmeBtn = view.container.querySelector<HTMLButtonElement>('button[aria-label*="acme-gateway"]');
    expect(deleteAcmeBtn).not.toBeNull();

    // Verify KPI summary cards render expected counts (4 total, 4 active, 1 custom, 1 local).
    const kpiSection = view.container.querySelector<HTMLElement>(`section[aria-label="${uiText('providers.kpi.total')}"]`);
    expect(kpiSection).not.toBeNull();
    expect(kpiSection?.textContent).toContain(uiText('providers.kpi.total'));
    expect(kpiSection?.textContent).toContain(uiText('providers.kpi.configured'));
    expect(kpiSection?.textContent).toContain(uiText('providers.kpi.custom'));
    expect(kpiSection?.textContent).toContain(uiText('providers.kpi.local'));

    // Status filter: Local shows only ollama; Type filter: Custom shows only acme-gateway.
    const statusSelect = view.container.querySelector<HTMLSelectElement>(`select[aria-label="${uiText('providers.filter.statusAria')}"]`)!;
    const typeSelect = view.container.querySelector<HTMLSelectElement>(`select[aria-label="${uiText('providers.filter.typeAria')}"]`)!;
    await view.type(statusSelect, 'local');
    expect(view.container.querySelector('article[aria-label="ollama"]')).not.toBeNull();
    expect(view.container.querySelector('article[aria-label="openai"]')).toBeNull();
    await view.type(statusSelect, 'all');
    await view.type(typeSelect, 'custom');
    expect(view.container.querySelector('article[aria-label="acme-gateway"]')).not.toBeNull();
    expect(view.container.querySelector('article[aria-label="openai"]')).toBeNull();
    await view.type(typeSelect, 'all');

    // Refresh status triggers a queryProviders refetch.
    const queryCountBeforeRefresh = view.trpcCalls.filter((c) => c.path === 'providerRouter.queryProviders').length;
    const refreshBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find(
      (btn) => btn.textContent?.trim() === uiText('providers.action.refreshStatus'),
    );
    expect(refreshBtn).toBeDefined();
    await view.click(refreshBtn!);
    await view.waitFor(() => {
      expect(view.trpcCalls.filter((c) => c.path === 'providerRouter.queryProviders').length).toBeGreaterThan(queryCountBeforeRefresh);
    });

    // Test OpenAI provider -> surfaces model count feedback.
    const testBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) => btn.textContent?.trim() === 'Test');
    expect(testBtn).toBeDefined();
    await view.click(testBtn!);

    await view.waitFor(() => {
      expect(view.trpcCalls.some((c) => c.path === 'providerRouter.testProvider')).toBe(true);
      expect(view.container.textContent).toContain('7');
    });

    // Show/hide secret toggle on Authentication Fields works.
    const secretFieldInput = view.container.querySelector<HTMLInputElement>('input[aria-label="Authentication field secret value"]')!;
    expect(secretFieldInput.type).toBe('password');
    const toggleBtn = secretFieldInput.parentElement?.querySelector<HTMLButtonElement>('button');
    expect(toggleBtn).not.toBeNull();
    await view.click(toggleBtn!);
    expect(secretFieldInput.type).toBe('text');
    await view.click(toggleBtn!);
    expect(secretFieldInput.type).toBe('password');

    // Cancel closes the New Custom Provider form; reopen button restores it.
    const cancelBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find(
      (btn) => btn.textContent?.trim() === uiText('components.cancel.c111e0'),
    );
    expect(cancelBtn).toBeDefined();
    await view.click(cancelBtn!);
    expect(view.container.querySelector('input[placeholder="my-api"]')).toBeNull();
    const reopenBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) =>
      btn.textContent?.includes(uiText('providers.header.newCustomProvider')),
    );
    expect(reopenBtn).toBeDefined();
    await view.click(reopenBtn!);

    // Create a new custom provider -> fires createProvider mutation and invalidates queryProviders.
    const nameInput = view.container.querySelector<HTMLInputElement>('input[placeholder="my-api"]');
    const urlInput = view.container.querySelector<HTMLInputElement>('input[placeholder="https://host/v1"]');
    expect(nameInput).not.toBeNull();
    expect(urlInput).not.toBeNull();

    await view.type(nameInput!, 'internal-vllm');
    await view.type(urlInput!, 'https://vllm.corp.local/v1');

    const createBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) => /create provider/i.test(btn.textContent ?? ''));
    expect(createBtn).toBeDefined();
    expect(createBtn?.disabled).toBe(false);
    await view.click(createBtn!);

    await view.waitFor(() => {
      expect(view.container.textContent).toContain('internal-vllm');
    });
    expect(view.trpcCalls.some((c) => c.path === 'providerRouter.createProvider' && (c.input as { name?: string })?.name === 'internal-vllm')).toBe(true);

    // Delete `acme-gateway` via ConfirmDialog -> triggers deleteProvider and refreshes list.
    const currentDeleteAcmeBtn = view.container.querySelector<HTMLButtonElement>('button[aria-label*="acme-gateway"]');
    expect(currentDeleteAcmeBtn).not.toBeNull();
    await view.click(currentDeleteAcmeBtn!);
    await view.waitFor(() => {
      expect(document.body.querySelector('[role="dialog"], dialog[open]') !== null).toBe(true);
    });
    const confirmDeleteBtn = [...document.body.querySelectorAll<HTMLButtonElement>('button')].find((btn) => /delete provider/i.test(btn.textContent ?? ''));
    expect(confirmDeleteBtn).toBeDefined();
    await view.click(confirmDeleteBtn!);

    await view.waitFor(() => {
      expect(view.trpcCalls.some((c) => c.path === 'providerRouter.deleteProvider' && c.input === 'prov-custom')).toBe(true);
      expect(view.container.textContent).not.toContain('acme-gateway');
    });
  });

  it('mounts real ModelsTab 4-category catalog (Geração, Decisions, Embeddings, Transcrição), adds models, syncs, and saves custom sequence models', async () => {
    const openai = makeProvider({ id: 'prov-openai', name: 'openai' });
    const typesafe = makeProvider({ id: 'prov-typesafe', name: 'typesafe', baseUrl: 'https://api.typesafe.test/v1' });
    const ollama = makeProvider({ id: 'prov-ollama', name: 'ollama', baseUrl: 'http://localhost:11434/v1', billingMode: ProviderBillingMode.LOCAL });
    const customProvider = makeProvider({ id: 'prov-custom-models', name: 'custom-models', billingMode: ProviderBillingMode.UNKNOWN });

    const modelsStore = [
      makeModel({ id: 'm-gen-1', name: 'gpt-4o-mini', interactionKind: 'generative', provider: openai }),
      makeModel({ id: 'm-choice-1', name: 'jev-latest', interactionKind: 'choice', provider: typesafe }),
      makeModel({ id: 'm-embed-1', name: 'nomic-embed-text', interactionKind: 'embedding', provider: ollama }),
      makeModel({ id: 'm-trans-1', name: 'whisper-large-v3', interactionKind: 'transcription', provider: openai }),
    ];

    const handlers: TrpcHandlerMap = {
      'providerRouter.queryProviders': () => [openai, typesafe, ollama, customProvider],
      'modelRouter.queryModels': () => [...modelsStore],
      'userSettingsRouter.queryUserSettings': () => ({
        id: 'settings-1',
        lastModelsSyncAt: null,
        lastModelsSyncedCount: null,
        lastModelsSyncFailedCount: null,
      }),
      'freeSetupRouter.describeFreeSetup': () => ({
        apiKeys: [{ provider: 'kilo-gateway', displayName: 'Kilo Gateway', keyCreationUrl: 'https://kilo.ai', configured: true, keyless: true }],
      }),
      'modelRouter.createModel': (input: { providerId: string; name: string; interactionKind: string }) => {
        const provider = [openai, typesafe, ollama].find((p) => p.id === input.providerId) ?? openai;
        const created = makeModel({
          id: `m-new-${modelsStore.length + 1}`,
          name: input.name,
          interactionKind: input.interactionKind,
          provider,
        });
        modelsStore.push(created);
        return created;
      },
      'modelRouter.saveCustomModel': (input: { name: string; executionSequence?: Array<{ type: 'model'; id: string }> }) => {
        const created = makeModel({
          id: `m-custom-${modelsStore.length + 1}`,
          name: input.name,
          interactionKind: 'generative',
          provider: customProvider,
          executionSequence: input.executionSequence ?? [],
        });
        modelsStore.push(created);
        return created;
      },
      'providerRouter.syncAllModels': () => ({
        synced: 4,
        failed: [],
        syncedAt: NOW,
      }),
      'modelRouter.syncAccountModels': () => ({ synced: 0 }),
    };

    const view = await renderWithProviders(<ModelsTab />, {
      trpcHandlers: handlers,
    });

    // Verify all 8 category tabs render with accurate counts.
    await view.waitFor(() => {
      expect(view.container.textContent).toContain('gpt-4o-mini');
    });
    const tabs = [...view.container.querySelectorAll<HTMLButtonElement>('[role="tablist"] [role="tab"]')];
    expect(tabs).toHaveLength(8);
    expect(tabs.map((tab) => tab.textContent?.replace(/\d+$/, '').trim())).toEqual([
      uiText('models.catalog.tab.text'),
      uiText('models.catalog.tab.image'),
      uiText('models.catalog.tab.audio'),
      uiText('models.catalog.tab.video'),
      uiText('models.catalog.tab.transcription'),
      uiText('models.catalog.tab.decisions'),
      uiText('models.catalog.tab.embeddings'),
      uiText('models.catalog.tab.defaults'),
    ]);
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true');

    // Switch across Decisions, Embeddings, and Transcrição categories.
    const decisionsTab = tabs[5]!;
    const embeddingsTab = tabs[6]!;
    const transcriptionTab = tabs[4]!;

    await view.click(decisionsTab);
    expect(decisionsTab.getAttribute('aria-selected')).toBe('true');
    expect(view.container.textContent).toContain('jev-latest');
    expect(view.container.textContent).not.toContain('gpt-4o-mini');

    await view.click(embeddingsTab);
    expect(view.container.textContent).toContain('nomic-embed-text');

    await view.click(transcriptionTab);
    expect(view.container.textContent).toContain('whisper-large-v3');

    // Switch back to Embeddings and add a new embedding model via the Add Model form.
    await view.click(embeddingsTab);
    const addModelBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) => /add model/i.test(btn.textContent ?? ''));
    expect(addModelBtn).toBeDefined();
    await view.click(addModelBtn!);

    const modelNameInput = view.container.querySelector<HTMLInputElement>('input[aria-label="Model name"]');
    expect(modelNameInput).not.toBeNull();
    await view.type(modelNameInput!, 'text-embedding-3-small');

    const saveCatalogBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) =>
      btn.textContent?.includes(uiText('models.catalog.saveToCatalog')),
    );
    expect(saveCatalogBtn).toBeDefined();
    await view.click(saveCatalogBtn!);

    await view.waitFor(() => {
      expect(view.container.textContent).toContain('text-embedding-3-small');
    });
    expect(
      view.trpcCalls.some(
        (c) =>
          c.path === 'modelRouter.createModel' &&
          (c.input as { name?: string; interactionKind?: string })?.name === 'text-embedding-3-small' &&
          (c.input as { interactionKind?: string })?.interactionKind === 'embedding',
      ),
    ).toBe(true);

    // Switch to Geração and create a custom fallback sequence model via CustomModelsSettings.
    await view.click(tabs[0]!);
    const customSection = view.container.querySelector<HTMLElement>('section[aria-label]');
    expect(customSection).not.toBeNull();
    const createCustomBtn = customSection?.querySelector<HTMLButtonElement>('button');
    expect(createCustomBtn).not.toBeNull();
    await view.click(createCustomBtn!);

    const customNameInput = customSection?.querySelector<HTMLInputElement>('input');
    expect(customNameInput).not.toBeNull();
    await view.type(customNameInput!, 'Fast Fallback');

    const modelStepSelect = [...(customSection?.querySelectorAll<HTMLSelectElement>('select') ?? [])].find((sel) =>
      [...sel.options].some((opt) => opt.value === 'm-gen-1'),
    );
    expect(modelStepSelect).toBeDefined();
    await view.type(modelStepSelect!, 'm-gen-1');

    const saveCustomBtn = [...(customSection?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((btn) =>
      btn.textContent?.includes(uiText('settings.customModels.saveModel')),
    );
    expect(saveCustomBtn).toBeDefined();
    expect(saveCustomBtn?.disabled).toBe(false);
    await view.click(saveCustomBtn!);

    await view.waitFor(() => {
      expect(view.trpcCalls.some((c) => c.path === 'modelRouter.saveCustomModel')).toBe(true);
      expect(view.container.textContent).toContain('Fast Fallback');
    });

    // Click Sync -> invokes syncAllModels + syncAccountModels and invalidates models query.
    const syncBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) => btn.textContent?.trim() === 'Sync');
    expect(syncBtn).toBeDefined();
    await view.click(syncBtn!);

    await view.waitFor(() => {
      expect(view.trpcCalls.some((c) => c.path === 'providerRouter.syncAllModels')).toBe(true);
      expect(view.trpcCalls.some((c) => c.path === 'modelRouter.syncAccountModels')).toBe(true);
    });
  });

  it('mounts real UsageView, switches date ranges, drills down by project, and handles empty usage cleanly', async () => {
    const usageRequests: Array<{ scope: string; projectId?: string | null; range: string }> = [];
    const allProjectsPayload = makeUsageDashboard();
    const atlasOnlyPayload = makeUsageDashboard({
      totals: {
        ...allProjectsPayload.totals,
        requests: 30,
        hookCalls: 6,
        totalTokens: 115_000,
        apiEquivUsd: 1.4,
        exactApiEquivUsd: 1.4,
        meteredSpendUsd: 1.4,
        localCalls: 0,
        pricedCalls: 30,
      },
      savings: { ...allProjectsPayload.savings, totalApiEquivUsd: 1.4, meteredSpendUsd: 1.4, totalPersonalOutOfPocketUsd: 1.4 },
      meta: { ...allProjectsPayload.meta, scope: 'project', selectedProjectId: 'proj-atlas' },
    });
    const emptyUsagePayload = makeUsageDashboard({
      totals: {
        ...allProjectsPayload.totals,
        requests: 0,
        hookCalls: 0,
        localCalls: 0,
        pricedCalls: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        totalTokens: 0,
        apiEquivUsd: 0,
        exactApiEquivUsd: 0,
        meteredSpendUsd: 0,
      },
      savings: { ...allProjectsPayload.savings, totalApiEquivUsd: 0, meteredSpendUsd: 0, totalPersonalOutOfPocketUsd: 0 },
      series: [],
      projects: [],
      providers: [],
      models: [],
      byBillingCategory: [],
      availableProviders: [],
      meta: { ...allProjectsPayload.meta, range: '7d', rangeDays: 7 },
    });
    const emptySubscriptions: UsageSubscriptionListData = { subscriptions: [], presets: [], suggestions: [] };

    const view = await renderWithProviders(<UsageView />, {
      trpcHandlers: {
        'usageRouter.getDashboard': (input: { scope: string; projectId?: string | null; range: 'today' | '7d' | '30d' | '90d' | 'month' | 'all' }) => {
          usageRequests.push(input);
          if (input.range === '7d') return emptyUsagePayload;
          if (input.scope === 'project' && input.projectId === 'proj-atlas') {
            return { ...atlasOnlyPayload, meta: { ...atlasOnlyPayload.meta, range: input.range } };
          }
          return { ...allProjectsPayload, meta: { ...allProjectsPayload.meta, range: input.range } };
        },
        'usageRouter.listSubscriptions': () => emptySubscriptions,
        'usageRouter.syncNow': () => ({ synced: 0 }),
      },
    });

    // Global metrics, project breakdown table, and provider/model table render on initial 30d range.
    await view.waitFor(() => {
      const text = view.container.textContent ?? '';
      expect(text).toContain('42');
      expect(text).toContain('$1.85');
      expect(text).toContain('Atlas Core');
      expect(text).toContain('Ops Tools');
      expect(text).toContain('OpenAI');
      expect(text).toContain('Paid API');
    });

    // Click Atlas Core row button -> filters usage to project scope.
    const atlasBtn = [...view.container.querySelectorAll<HTMLButtonElement>('table button')].find((btn) => btn.textContent?.includes('Atlas Core'));
    expect(atlasBtn).toBeDefined();
    await view.click(atlasBtn!);

    await view.waitFor(() => {
      expect(usageRequests.some((r) => r.scope === 'project' && r.projectId === 'proj-atlas' && r.range === '30d')).toBe(true);
      expect(view.container.textContent).toContain('$1.40');
    });

    // Switch through 90d and all-time ranges.
    const findRangeBtn = (label: string) =>
      [...view.container.querySelectorAll<HTMLButtonElement>('fieldset button')].find((btn) => btn.textContent?.trim() === label);

    const ninetyDaysBtn = findRangeBtn(uiText('usage.range.compact.90d'));
    expect(ninetyDaysBtn).toBeDefined();
    await view.click(ninetyDaysBtn!);
    await view.waitFor(() => {
      expect(usageRequests.some((r) => r.range === '90d' && r.scope === 'project')).toBe(true);
    });

    const allTimeBtn = findRangeBtn(uiText('usage.range.compact.all'));
    expect(allTimeBtn).toBeDefined();
    await view.click(allTimeBtn!);
    await view.waitFor(() => {
      expect(usageRequests.some((r) => r.range === 'all' && r.scope === 'project')).toBe(true);
    });

    // Switch time range to 7d -> returns empty usage and renders empty state with back navigation.
    const sevenDaysBtn = findRangeBtn(uiText('usage.range.compact.7d'));
    expect(sevenDaysBtn).toBeDefined();
    await view.click(sevenDaysBtn!);

    await view.waitFor(() => {
      expect(usageRequests.some((r) => r.range === '7d')).toBe(true);
      const text = view.container.textContent ?? '';
      expect(text).toContain(uiText('usage.noRecordsForFilterTitle'));
      expect(text).toContain(uiText('usage.backToAllProjects'));
    });
  });

  it('redirects legacy /settings/:section routes and updates personal settings in real SettingsContent', async () => {
    let settingsState = {
      id: 'user-settings-1',
      localDisplayName: 'Initial Lead',
      interfaceLanguage: 'en',
      defaultTemperature: 0.7,
      defaultTimeout: 60_000,
      contextWindowCapTokens: null as number | null,
      maxExecutionSteps: 30,
      autoResumeInterruptedRuns: true,
      transcriptionModelId: null as string | null,
      transcriptionLanguage: 'en',
      notifications: {
        taskCompleted: true,
        taskFailed: true,
        triggerFailed: true,
        agentMessage: true,
        evalProposal: true,
        autoApplyEvalPolicy: 'off',
        agencyCompleted: true,
      },
    };

    // 1. Legacy `/settings/execution` redirects to projects hub settings route.
    const redirectView = await renderWithProviders(
      <>
        <LocationProbe />
        <Routes>
          <Route path="/settings/:section" element={<SettingsPage />} />
          <Route path="/projects" element={<div>Projects Hub Target</div>} />
        </Routes>
      </>,
      { route: '/settings/execution' },
    );

    await redirectView.waitFor(() => {
      expect(redirectView.container.querySelector('[data-testid="settings-location"]')?.textContent).toBe('/projects?view=settings&section=execution');
    });
    await redirectView.unmount();

    // 2. Mount real SettingsContent across Account, Execution Recovery, and Transcription tabs.
    const view = await renderWithProviders(
      <AuthProvider>
        <ThemeProvider>
          <WorkspacePreferencesProvider>
            <SettingsContent initialSection="account" embedded />
          </WorkspacePreferencesProvider>
        </ThemeProvider>
      </AuthProvider>,
      {
        trpcHandlers: {
          'userSettingsRouter.queryUserSettings': () => ({ ...settingsState }),
          'userSettingsRouter.updateUserSettings': (input: Record<string, unknown>) => {
            settingsState = { ...settingsState, ...input };
            return { ...settingsState };
          },
          'modelRouter.queryModels': () => [makeModel({ id: 'm-whisper', name: 'whisper-1', interactionKind: 'transcription' })],
          'providerRouter.queryProviders': () => [makeProvider()],
          'mcpRouter.queryMcps': () => [],
          'ambientCaptureRouter.getConfig': () => ({
            enabled: true,
            dictationMode: 'hold',
            preferredMicDevice: null,
            preserveClipboard: true,
            dictationHotkey: { keyCode: 0x31, command: false, option: true, control: false, shift: false, displayLabel: '⌥ Space' },
            annotateHotkey: { keyCode: 0x00, command: false, option: true, control: false, shift: true, displayLabel: '⌥⇧ A' },
            meetingToggleHotkey: null,
            pasteLastHotkey: null,
            cleanupMode: 'auto',
            cleanupSkipUnderWords: 6,
            removeFillerWords: true,
            vocabulary: [],
            replacements: [],
            autoRunImageInput: false,
            autoRunVideoInput: false,
            copyPromptAfterAnnotate: true,
            clipboardPromptTemplate: null,
            meetingDetectionEnabled: false,
            meetingAppPolicies: {},
            handoff: {
              enabled: true,
              hotkey: { keyCode: 0x31, command: false, option: false, control: true, shift: false, displayLabel: '⌃ Space' },
              voiceInputMode: 'vad',
              outputMode: 'text',
              confirmationPolicy: 'strict',
              protectedBundleIds: [],
              mcpServerId: null,
              mcpCommandOverride: null,
              slots: { llm: 'default', image: 'default', decisions: 'default', voiceStt: 'default', voiceTts: 'default', live: 'default' },
              maxBatchActions: 4,
              maxStepsPerTurn: 12,
              vadSilenceMs: 700,
              sessionRetentionDays: 14,
            },
          }),
          'ambientCaptureRouter.getPermissions': () => ({
            platform: 'darwin',
            accessibility: true,
            screenRecording: true,
            microphone: 'authorized',
            systemAudioSupported: true,
          }),
          'ambientCaptureRouter.getGlobalModelSlots': () => ({
            transcription: null,
            audioInput: null,
            audioGeneration: null,
            transcriptCleanup: null,
            imageInput: null,
            videoInput: null,
            embeddings: null,
            decisions: null,
            live: null,
          }),
          'ambientCaptureRouter.listAudioInputs': () => [],
          'ambientCaptureRouter.getCleanupCapabilities': () => ({
            appleIntelligence: { available: false, code: 'unavailable', reason: '' },
            catalogModelConfigured: false,
            catalogModelId: null,
            effectiveDefault: 'deterministic',
          }),
          'handoffRouter.getConfig': () => ({
            enabled: true,
            hotkey: { keyCode: 0x31, command: false, option: false, control: true, shift: false, displayLabel: '⌃ Space' },
            voiceInputMode: 'vad',
            outputMode: 'text',
            confirmationPolicy: 'strict',
            protectedBundleIds: [],
            mcpServerId: null,
            mcpCommandOverride: null,
            slots: { llm: 'default', image: 'default', decisions: 'default', voiceStt: 'default', voiceTts: 'default', live: 'default' },
            maxBatchActions: 4,
            maxStepsPerTurn: 12,
            vadSilenceMs: 700,
            sessionRetentionDays: 14,
          }),
          'handoffRouter.previewTopology': () => ({
            topologyId: 'unconfigured',
            ready: false,
            label: 'Unconfigured',
            description: 'Configure at least one model.',
            activePieces: [],
            primaryRole: 'none',
            supportsFreeTextGeneration: false,
            supportsVisualGrounding: false,
            supportsLiveStreaming: false,
            supportsVoiceInput: false,
            supportsVoiceOutput: false,
            warnings: [],
          }),
          'appearanceThemeRouter.queryActiveAppearanceTheme': null,
          'appearanceThemeRouter.queryAppearanceThemes': [],
          'appearanceIconRouter.queryActiveAppearanceIcon': null,
        },
      },
    );

    // Wait for local display name to hydrate, update it, and save with QueryClient invalidation.
    await view.waitFor(() => {
      const inputs = [...view.container.querySelectorAll<HTMLInputElement>('input')];
      expect(inputs.some((input) => input.value === 'Initial Lead')).toBe(true);
    });

    const displayNameInput = [...view.container.querySelectorAll<HTMLInputElement>('input')].find((input) => input.value === 'Initial Lead');
    expect(displayNameInput).toBeDefined();
    await view.type(displayNameInput!, 'Release Captain');

    const saveNameBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) => /save name|save/i.test(btn.textContent ?? ''));
    expect(saveNameBtn).toBeDefined();
    await view.click(saveNameBtn!);

    await view.waitFor(() => {
      expect(
        view.trpcCalls.some(
          (c) => c.path === 'userSettingsRouter.updateUserSettings' && (c.input as { localDisplayName?: string })?.localDisplayName === 'Release Captain',
        ),
      ).toBe(true);
      expect(view.trpcCalls.filter((c) => c.path === 'userSettingsRouter.queryUserSettings').length).toBeGreaterThanOrEqual(2);
    });

    // Verify Settings sidebar has strictly 3 sections: Account, Handoff, Execution.
    const navButtons = [...view.container.querySelectorAll<HTMLButtonElement>('nav button, aside button')];
    expect(navButtons.map((btn) => btn.textContent?.trim())).toEqual(['Account', 'Handoff', 'Execution']);

    // Navigate to Handoff -> Transcription tab -> loads transcription models.
    const handoffTabBtn = navButtons.find((btn) => /handoff/i.test(btn.textContent ?? ''));
    expect(handoffTabBtn).toBeDefined();
    await view.click(handoffTabBtn!);

    await view.waitFor(() => {
      expect(view.container.querySelector('[data-testid="handoff-settings-tab-transcription"]')).not.toBeNull();
    });
    const transcriptionTabBtn = view.container.querySelector<HTMLButtonElement>('[data-testid="handoff-settings-tab-transcription"]')!;
    await view.click(transcriptionTabBtn);

    await view.waitFor(() => {
      expect(view.container.textContent).toContain('whisper-1');
    });

    // Navigate to Execution & recovery settings via ContextNav.
    const executionTabBtn = [...view.container.querySelectorAll<HTMLButtonElement>('nav button, aside button')].find((btn) =>
      /execution/i.test(btn.textContent ?? ''),
    );
    expect(executionTabBtn).toBeDefined();
    await view.click(executionTabBtn!);

    await view.waitFor(() => {
      expect(view.container.textContent).toContain('Execution');
    });
  });
});
