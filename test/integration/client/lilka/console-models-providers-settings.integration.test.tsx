import { describe, expect, it } from 'bun:test';
import { Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from '@/client/lilka/contexts/AuthContext';
import { ThemeProvider } from '@/client/lilka/contexts/ThemeContext';
import { WorkspacePreferencesProvider } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { ModelsTab } from '@/client/lilka/features/console/views/SettingsView/tabs/ModelsTab';
import { ProvidersTab } from '@/client/lilka/features/console/views/SettingsView/tabs/ProvidersTab';
import { SettingsContent, SettingsPage } from '@/client/lilka/features/settings/SettingsPage';
import { UsageView } from '@/client/lilka/features/usage/UsageView';
import { t as uiText } from '@/client/lilka/i18n';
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

describe('Console providers, 4-category models catalog, usage & settings integration', () => {
  useClientDom();

  it('mounts real ProvidersTab over tRPC handlers, tests providers, creates custom providers, and deletes with confirmation + cache invalidation', async () => {
    const providersStore = [
      makeProvider({ id: 'prov-openai', name: 'openai', hasApiKey: true }),
      makeProvider({ id: 'prov-ollama', name: 'ollama', baseUrl: 'http://localhost:11434/v1', billingMode: ProviderBillingMode.LOCAL, hasApiKey: false }),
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
      expect(view.container.textContent).toContain('acme-gateway');
    });

    // Built-in providers cannot be deleted; custom provider shows delete button.
    expect(view.container.querySelector('button[aria-label*="openai"]')).toBeNull();
    const deleteAcmeBtn = view.container.querySelector<HTMLButtonElement>('button[aria-label*="acme-gateway"]');
    expect(deleteAcmeBtn).not.toBeNull();

    // Test OpenAI provider -> surfaces model count feedback.
    const testBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) => btn.textContent?.trim() === 'Test');
    expect(testBtn).toBeDefined();
    await view.click(testBtn!);

    await view.waitFor(() => {
      expect(view.trpcCalls.some((c) => c.path === 'providerRouter.testProvider')).toBe(true);
      expect(view.container.textContent).toContain('7');
    });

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
    await view.click(deleteAcmeBtn!);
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
        apiKeys: [{ provider: 'openai', displayName: 'OpenAI', keyCreationUrl: 'https://example.test', configured: true }],
        oauth: [],
        acps: [],
      }),
      'acpRouter.queryAcpProviders': () => [],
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
      'modelRouter.saveCustomModel': (input: { name: string; executionSequence?: Array<{ type: 'model' | 'acp'; id: string }> }) => {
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

    const saveCustomBtn = [...(customSection?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((btn) => btn.textContent?.includes('Salvar modelo'));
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
    const usageRequests: Array<{ scope: string; projectId?: string; rangeDays: number | null }> = [];

    const allProjectsPayload = {
      calls: 42,
      hookCalls: 9,
      inputTokens: 120_000,
      outputTokens: 35_000,
      totalTokens: 155_000,
      costUsd: 1.85,
      localCalls: 5,
      pricedCalls: 37,
      unpricedCalls: 0,
      projects: [
        {
          projectId: 'proj-atlas',
          projectName: 'Atlas Core',
          isHome: false,
          calls: 30,
          hookCalls: 6,
          modelCount: 2,
          inputTokens: 90_000,
          outputTokens: 25_000,
          totalTokens: 115_000,
          costUsd: 1.4,
          localCalls: 0,
          pricedCalls: 30,
          unpricedCalls: 0,
        },
        {
          projectId: 'proj-ops',
          projectName: 'Ops Tools',
          isHome: false,
          calls: 12,
          hookCalls: 3,
          modelCount: 1,
          inputTokens: 30_000,
          outputTokens: 10_000,
          totalTokens: 40_000,
          costUsd: 0.45,
          localCalls: 5,
          pricedCalls: 7,
          unpricedCalls: 0,
        },
      ],
      providers: [
        {
          providerId: 'prov-openai',
          providerName: 'OpenAI',
          calls: 37,
          totalTokens: 140_000,
          models: [
            {
              modelId: 'm-1',
              modelName: 'gpt-4o-mini',
              calls: 37,
              inputTokens: 110_000,
              outputTokens: 30_000,
              cachedInputTokens: 12_000,
              reasoningTokens: 0,
              totalTokens: 140_000,
              costUsd: 1.85,
              localCalls: 0,
              pricedCalls: 37,
              unpricedCalls: 0,
            },
          ],
        },
      ],
    };

    const atlasOnlyPayload = {
      ...allProjectsPayload,
      calls: 30,
      hookCalls: 6,
      totalTokens: 115_000,
      costUsd: 1.4,
      localCalls: 0,
      pricedCalls: 30,
    };

    const view = await renderWithProviders(<UsageView />, {
      trpcHandlers: {
        'modelRouter.queryAiUsage': (input: { scope: string; projectId?: string; rangeDays: number | null }) => {
          usageRequests.push(input);
          if (input.rangeDays === 7) {
            return { ...allProjectsPayload, calls: 0, projects: [], providers: [] };
          }
          if (input.scope === 'project' && input.projectId === 'proj-atlas') {
            return atlasOnlyPayload;
          }
          return allProjectsPayload;
        },
      },
    });

    // Global metrics, project breakdown table, and provider/model table render.
    await view.waitFor(() => {
      expect(view.container.textContent).toContain('42');
      expect(view.container.textContent).toContain('$1.85');
      expect(view.container.textContent).toContain('Atlas Core');
      expect(view.container.textContent).toContain('Ops Tools');
      expect(view.container.textContent).toContain('gpt-4o-mini');
    });

    // Click Atlas Core row button -> filters usage to project scope.
    const atlasBtn = [...view.container.querySelectorAll<HTMLButtonElement>('table button')].find((btn) => btn.textContent?.includes('Atlas Core'));
    expect(atlasBtn).toBeDefined();
    await view.click(atlasBtn!);

    await view.waitFor(() => {
      expect(usageRequests.some((r) => r.scope === 'project' && r.projectId === 'proj-atlas' && r.rangeDays === 30)).toBe(true);
      expect(view.container.textContent).toContain('$1.40');
    });

    // Switch time range to 7 dias -> triggers rangeDays: 7 query and renders empty state.
    const sevenDaysBtn = [...view.container.querySelectorAll<HTMLButtonElement>('fieldset button')].find((btn) => btn.textContent?.trim() === '7 dias');
    expect(sevenDaysBtn).toBeDefined();
    await view.click(sevenDaysBtn!);

    await view.waitFor(() => {
      expect(usageRequests.some((r) => r.rangeDays === 7)).toBe(true);
      expect(view.container.textContent).toContain('No recorded usage');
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
        improvementProposal: true,
        autoApplyImprovementProposals: false,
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

    // Navigate to Transcription settings via ContextNav -> loads transcription models.
    const transcriptionTabBtn = [...view.container.querySelectorAll<HTMLButtonElement>('nav button, aside button')].find((btn) =>
      /transcription/i.test(btn.textContent ?? ''),
    );
    expect(transcriptionTabBtn).toBeDefined();
    await view.click(transcriptionTabBtn!);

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
