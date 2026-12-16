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

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      modelRouter: { queryModels: { invalidate: async () => undefined } },
      agentRouter: { queryAgents: { invalidate: async () => undefined } },
      userSettingsRouter: { queryUserSettings: { invalidate: async () => undefined } },
      knowledgeLabsRouter: { getEmbeddingSettings: { invalidate: async () => undefined } },
    }),
    modelRouter: {
      queryModels: { useQuery: () => ({ data: catalogModels, isLoading: false, isError: false }) },
      syncAccountModels: inertMutation,
      createModel: inertMutation,
      updateModel: inertMutation,
      deleteModel: inertMutation,
    },
    providerRouter: {
      queryProviders: { useQuery: () => ({ data: providers, isLoading: false, isError: false }) },
      syncAllModels: inertMutation,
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
      expect(container.querySelector('[aria-label="gemini-2.5-flash-image"]')).not.toBeNull();
      expect(container.querySelector('[aria-label="gemini-2.5-pro"]')).not.toBeNull();
      expect(container.querySelector('[aria-label="flux-1.1-pro"]')).toBeNull();
      expect(container.querySelector('[aria-label="tts-1"]')).toBeNull();

      // Switch to Image tab: shows hybrid, omni (image input), and flux (image output), hides tts-1
      const imageTab = findTabByText(uiText('models.catalog.tab.image'));
      expect(imageTab).toBeDefined();
      await act(async () => imageTab?.click());

      expect(container.querySelector('[aria-label="gemini-2.5-flash-image"]')).not.toBeNull();
      expect(container.querySelector('[aria-label="gemini-2.5-pro"]')).not.toBeNull();
      expect(container.querySelector('[aria-label="flux-1.1-pro"]')).not.toBeNull();
      expect(container.querySelector('[aria-label="tts-1"]')).toBeNull();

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
    } finally {
      await act(async () => root.unmount());
      container.remove();
      window.happyDOM.abort();
    }
  });
});
