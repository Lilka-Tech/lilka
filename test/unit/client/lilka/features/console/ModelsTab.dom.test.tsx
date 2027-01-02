import { describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { t as uiText } from '@/client/lilka/i18n';

const catalogModels = [
  {
    id: 'm-hybrid',
    name: 'gemini-2.5-flash-image',
    interactionKind: 'generative',
    inputModalities: ['text', 'image'],
    outputModalities: ['text', 'image'],
    capabilitiesManualOverride: false,
    contextWindow: 1_000_000,
    openRouterId: 'google/gemini-2.5-flash-image',
    provider: { id: 'p-google', name: 'google', billingMode: 'metered' },
  },
  {
    id: 'm-omni',
    name: 'gemini-2.5-pro',
    interactionKind: 'generative',
    inputModalities: ['text', 'image', 'audio', 'video'],
    outputModalities: ['text'],
    capabilitiesManualOverride: false,
    contextWindow: 1_000_000,
    openRouterId: 'google/gemini-2.5-pro',
    provider: { id: 'p-google', name: 'google', billingMode: 'metered' },
  },
  {
    id: 'm-flux',
    name: 'flux-1.1-pro',
    interactionKind: 'media',
    inputModalities: ['text'],
    outputModalities: ['image'],
    capabilitiesManualOverride: false,
    provider: { id: 'p-or', name: 'openrouter', billingMode: 'metered' },
  },
  {
    id: 'm-tts',
    name: 'tts-1',
    interactionKind: 'media',
    inputModalities: ['text'],
    outputModalities: ['audio'],
    capabilitiesManualOverride: false,
    provider: { id: 'p-openai', name: 'openai', billingMode: 'metered' },
  },
];

const providers = [
  { id: 'p-google', name: 'google', billingMode: 'metered', configurationRequired: false, hasApiKey: true, credentials: [] },
  { id: 'p-openai', name: 'openai', billingMode: 'metered', configurationRequired: false, hasApiKey: true, credentials: [] },
  { id: 'p-or', name: 'openrouter', billingMode: 'metered', configurationRequired: false, hasApiKey: true, credentials: [] },
];

const inertMutation = {
  useMutation: () => ({
    mutate: () => undefined,
    mutateAsync: async () => undefined,
    reset: () => undefined,
    isPending: false,
    isError: false,
    isSuccess: false,
    error: null,
  }),
};

mock.module('@/client/lilka/features/console/views/SettingsView/tabs/CustomModelsSettings', () => ({
  CustomModelsSettings: () => null,
}));

mock.module('@/client/lilka/features/console/views/AiView/LilkaFreeWizard', () => ({
  LilkaFreeWizard: () => null,
}));

let lastAgentUpdatePayload: Record<string, unknown> | null = null;

const agentsFixture = [
  {
    id: 'agent-global',
    name: 'lilkagent',
    scopeProjectId: null,
    toolCallPermissions: [],
  },
];

const toolsFixture = [
  { id: 'tool-gen-img', name: 'generate_image', group: { id: 'g-img', name: 'Media · Image', slug: 'media-image', icon: 'image' } },
  { id: 'tool-edit-img', name: 'edit_image', group: { id: 'g-img', name: 'Media · Image', slug: 'media-image', icon: 'image' } },
];

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      modelRouter: { queryModels: { invalidate: async () => undefined } },
      agentRouter: { queryAgents: { invalidate: async () => undefined } },
      toolRouter: { queryCapabilityCatalog: { invalidate: async () => undefined } },
      userSettingsRouter: { queryUserSettings: { invalidate: async () => undefined } },
      knowledgeLabsRouter: {
        getEmbeddingSettings: { invalidate: async () => undefined },
        getProjectIndexStatus: { invalidate: async () => undefined },
      },
    }),
    modelRouter: {
      queryModels: { useQuery: () => ({ data: catalogModels, isLoading: false, isError: false }) },
      listLocalModels: { useQuery: () => ({ data: { ollamaAvailable: false, models: [] }, isLoading: false, refetch: async () => undefined }) },
      downloadLocalModel: inertMutation,
      cancelLocalModelDownload: inertMutation,
      activateLocalModel: inertMutation,
      deleteLocalModel: inertMutation,
      syncAccountModels: inertMutation,
      createModel: inertMutation,
      updateModel: inertMutation,
      deleteModel: inertMutation,
    },
    providerRouter: {
      queryProviders: { useQuery: () => ({ data: providers, isLoading: false, isError: false }) },
      syncAllModels: inertMutation,
    },
    agentRouter: {
      queryAgents: { useQuery: () => ({ data: agentsFixture, isLoading: false, isError: false }) },
      updateAgent: {
        useMutation: () => ({
          mutate: (payload: Record<string, unknown>) => {
            lastAgentUpdatePayload = payload;
          },
          mutateAsync: async (payload: Record<string, unknown>) => {
            lastAgentUpdatePayload = payload;
          },
          isPending: false,
          isError: false,
          isSuccess: false,
          error: null,
        }),
      },
    },
    toolRouter: {
      queryTools: { useQuery: () => ({ data: toolsFixture, isLoading: false, isError: false }) },
    },
    userSettingsRouter: {
      queryUserSettings: {
        useQuery: () => ({
          data: {
            id: 'settings-1',
            defaultCapabilityModels: { imageGeneration: { modelId: 'm-flux', credentialId: null } },
          },
          isLoading: false,
        }),
      },
      updateUserSettings: inertMutation,
    },
  },
}));

const { ModelsTab } = await import('@/client/lilka/features/console/views/SettingsView/tabs/ModelsTab');

function setupDom() {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return window;
}

describe('ModelsTab multi-capability catalog & direction filters', () => {
  it('shows hybrid models in multiple categories, filters media tabs by input/generation direction, and opens the Defaults tab', async () => {
    const window = setupDom();
    const { createRoot } = await import('react-dom/client');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);

    const findTabByText = (text: string) =>
      [...container.querySelectorAll('[role="tab"]')].find((btn) => btn.textContent?.includes(text)) as HTMLButtonElement | undefined;
    const findDirectionPillByText = (text: string) =>
      [...container.querySelectorAll('fieldset button')].find((btn) => btn.textContent?.includes(text)) as HTMLButtonElement | undefined;

    try {
      await act(async () =>
        root.render(
          <MemoryRouter>
            <ModelsTab />
          </MemoryRouter>,
        ),
      );

      // Default tab is Text/Generation: shows gemini-2.5-flash-image and gemini-2.5-pro, excludes image-only flux-1.1-pro and audio-only tts-1
      expect(container.textContent).toContain(uiText('models.tasks.sectionTitle'));
      const tableHeaders = [...container.querySelectorAll('table thead th')].map((th) => th.textContent?.trim());
      expect(tableHeaders).toEqual([
        uiText('models.catalog.col.model'),
        uiText('models.catalog.col.capabilities'),
        uiText('models.catalog.col.contextWindow'),
        uiText('models.catalog.col.source'),
        uiText('models.catalog.col.actions'),
      ]);
      expect(container.querySelector('table tbody .lk-chip')).not.toBeNull();
      expect(container.querySelector('[aria-label="gemini-2.5-flash-image"]')).not.toBeNull();
      expect(container.querySelector('[aria-label="gemini-2.5-pro"]')).not.toBeNull();
      expect(container.querySelector('[aria-label="flux-1.1-pro"]')).toBeNull();
      expect(container.querySelector('[aria-label="tts-1"]')).toBeNull();

      // Quick filters (Provider, Capabilities, Source) filter rows and Clear filters restores them
      const providerSelect = container.querySelector<HTMLSelectElement>(`select[aria-label="${uiText('models.catalog.filterProviderAria')}"]`);
      const capabilitySelect = container.querySelector<HTMLSelectElement>(`select[aria-label="${uiText('models.catalog.filterCapabilityAria')}"]`);
      const sourceSelect = container.querySelector<HTMLSelectElement>(`select[aria-label="${uiText('models.catalog.filterSourceAria')}"]`);
      expect(providerSelect).not.toBeNull();
      expect(capabilitySelect).not.toBeNull();
      expect(sourceSelect).not.toBeNull();

      await act(async () => {
        if (!sourceSelect) return;
        sourceSelect.value = 'manual';
        sourceSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
      });
      expect(container.textContent).toContain(uiText('models.catalog.emptyFiltered'));
      const clearBtn = [...container.querySelectorAll('button')].find((btn) => btn.textContent?.trim() === uiText('models.catalog.clearFilters')) as
        | HTMLButtonElement
        | undefined;
      expect(clearBtn).toBeDefined();
      await act(async () => clearBtn?.click());
      expect(container.querySelector('[aria-label="gemini-2.5-pro"]')).not.toBeNull();

      // Row action menu opens with Edit / Copy ID / Delete actions
      const rowActionsBtn = container.querySelector<HTMLButtonElement>(
        `button[aria-label="${uiText('models.catalog.rowActionsAria', { value0: 'gemini-2.5-pro' })}"]`,
      );
      expect(rowActionsBtn).not.toBeNull();
      await act(async () => rowActionsBtn?.click());
      const menu = container.querySelector('[role="menu"]');
      expect(menu).not.toBeNull();
      const editMenuItem = [...(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])].find((btn) =>
        btn.textContent?.includes(uiText('models.catalog.action.edit')),
      );
      expect(editMenuItem).toBeDefined();
      await act(async () => editMenuItem?.click());
      expect(container.textContent).toContain(`${uiText('console.edit.model.f12ef3')} gemini-2.5-pro`);
      const cancelEditBtn = [...container.querySelectorAll('button')].find((btn) => btn.textContent?.trim() === uiText('console.cancel.editing.f62a5f')) as
        | HTMLButtonElement
        | undefined;
      await act(async () => cancelEditBtn?.click());

      // Switch to Image tab: shows hybrid, omni (image input), and flux (image output), hides tts-1
      const imageTab = findTabByText(uiText('models.catalog.tab.image'));
      expect(imageTab).toBeDefined();
      await act(async () => imageTab?.click());

      expect(container.querySelector('[aria-label="gemini-2.5-flash-image"]')).not.toBeNull();
      expect(container.querySelector('[aria-label="gemini-2.5-pro"]')).not.toBeNull();
      expect(container.querySelector('[aria-label="flux-1.1-pro"]')).not.toBeNull();
      expect(container.querySelector('[aria-label="tts-1"]')).toBeNull();

      // Pipeline task chips and task filter pills appear in HF format
      expect(container.textContent).toContain('text-to-image');
      expect(container.textContent).toContain('image-text-to-text');
      const t2iPill = [...container.querySelectorAll('[role="group"] button')].find((btn) => btn.textContent?.includes('text-to-image')) as
        | HTMLButtonElement
        | undefined;
      expect(t2iPill).toBeDefined();
      await act(async () => t2iPill?.click());
      expect(container.querySelector('[aria-label="flux-1.1-pro"]')).not.toBeNull();
      expect(container.querySelector('[aria-label="gemini-2.5-pro"]')).toBeNull();

      // Reset task filter to All tasks
      const allTasksPill = [...container.querySelectorAll('[role="group"] button')].find((btn) =>
        btn.textContent?.includes(uiText('models.tasks.filterAll')),
      ) as HTMLButtonElement | undefined;
      await act(async () => allTasksPill?.click());

      // Filter Image tab to "Input" only: hides flux-1.1-pro (output-only), keeps gemini-2.5-pro and gemini-2.5-flash-image
      const inputPill = findDirectionPillByText(uiText('models.catalog.direction.input'));
      expect(inputPill).toBeDefined();
      await act(async () => inputPill?.click());

      expect(container.querySelector('[aria-label="gemini-2.5-flash-image"]')).not.toBeNull();
      expect(container.querySelector('[aria-label="gemini-2.5-pro"]')).not.toBeNull();
      expect(container.querySelector('[aria-label="flux-1.1-pro"]')).toBeNull();

      // Filter Image tab to "Generation" only: hides gemini-2.5-pro (input-only), keeps gemini-2.5-flash-image and flux-1.1-pro
      const outputPill = findDirectionPillByText(uiText('models.catalog.direction.generation'));
      expect(outputPill).toBeDefined();
      await act(async () => outputPill?.click());

      expect(container.querySelector('[aria-label="gemini-2.5-flash-image"]')).not.toBeNull();
      expect(container.querySelector('[aria-label="flux-1.1-pro"]')).not.toBeNull();
      expect(container.querySelector('[aria-label="gemini-2.5-pro"]')).toBeNull();

      // Switch to Audio tab: shows both gemini-2.5-pro (audio input) and tts-1 (audio generation)
      const audioTab = findTabByText(uiText('models.catalog.tab.audio'));
      expect(audioTab).toBeDefined();
      await act(async () => audioTab?.click());

      expect(container.querySelector('[aria-label="gemini-2.5-pro"]')).not.toBeNull();
      expect(container.querySelector('[aria-label="tts-1"]')).not.toBeNull();
      expect(container.querySelector('[aria-label="flux-1.1-pro"]')).toBeNull();

      // Switch to Defaults tab: renders global capability defaults panel
      const defaultsTab = findTabByText(uiText('models.catalog.tab.defaults'));
      expect(defaultsTab).toBeDefined();
      await act(async () => defaultsTab?.click());

      expect(container.textContent).toContain(uiText('models.defaults.groupCognitionTitle'));
      expect(container.textContent).toContain(uiText('models.defaults.groupMediaTitle'));
      expect(container.textContent).toContain(uiText('models.defaults.slot.imageGeneration'));
      expect(container.textContent).toContain('describe_image');
      expect(container.textContent).toContain('generate_audio');

      // 1-click pack activation button grants the slot's tools to the selected agent
      const enableBtn = [...container.querySelectorAll('button')].find((btn) =>
        btn.textContent?.includes(uiText('models.defaults.enablePackAction', { value0: 'media-image', value1: 'lilkagent' })),
      ) as HTMLButtonElement | undefined;
      expect(enableBtn).toBeDefined();
      lastAgentUpdatePayload = null;
      await act(async () => enableBtn?.click());
      expect(lastAgentUpdatePayload).toMatchObject({
        id: 'agent-global',
        toolCallPermissions: [
          { kind: 'tool', toolId: 'tool-gen-img' },
          { kind: 'tool', toolId: 'tool-edit-img' },
        ],
      });
    } finally {
      await act(async () => root.unmount());
      container.remove();
      window.happyDOM.abort();
    }
  });
});
