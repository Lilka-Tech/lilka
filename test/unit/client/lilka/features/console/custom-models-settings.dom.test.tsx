import { afterEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const browser = new Window();
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  HTMLElement: browser.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
});
let configured = false;
const query = (data: unknown) => ({
  useQuery: () => ({ data, isLoading: false, isError: false }),
});
const invalidate = async () => {};
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      modelRouter: { queryModels: { invalidate } },
      agentRouter: { queryAgents: { invalidate } },
    }),
    modelRouter: {
      queryModels: query([
        { id: 'free', name: 'Lilka Free', provider: { name: 'custom-models' } },
        {
          id: 'other',
          name: 'My sequence',
          executionSequence: [],
          provider: { name: 'custom-models' },
        },
      ]),
      saveCustomModel: { useMutation: () => ({ isPending: false }) },
      deleteModel: { useMutation: () => ({ isPending: false }) },
    },
    providerRouter: { queryProviders: query([]) },
    acpRouter: { queryAcpProviders: query([]) },
    freeSetupRouter: {
      describeFreeSetup: {
        useQuery: () => ({
          data: { apiKeys: [{ configured }], oauth: [], acps: [] },
        }),
      },
    },
  },
}));
const { createRoot } = await import('react-dom/client');
const { CustomModelsSettings } = await import('@/client/lilka/features/console/views/SettingsView/tabs/CustomModelsSettings');
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.innerHTML = '';
});
it('shows the built-in model only after setup and keeps one custom model entry', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  configured = false;
  await act(async () => root!.render(<CustomModelsSettings />));
  expect(document.body.textContent).not.toContain('Lilka Free');
  expect(document.body.textContent).toContain('My sequence');
  configured = true;
  await act(async () => root!.render(<CustomModelsSettings />));
  expect(document.body.textContent?.match(/Lilka Free/g)).toHaveLength(1);
  expect(document.body.textContent).not.toContain('Manage connections');
});
