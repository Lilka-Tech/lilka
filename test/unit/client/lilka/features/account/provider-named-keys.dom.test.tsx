import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

const writes: unknown[] = [];
let invalidations = 0;
const noopMutation = { isPending: false, error: null, mutateAsync: async () => undefined };
mock.module('@/client/lilka/features/console/views/AiView/LilkaFreeWizard', () => ({ LilkaFreeSetupDialog: () => null }));
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      modelRouter: {
        queryModels: {
          invalidate: async () => {
            invalidations++;
          },
        },
      },
    }),
    freeSetupRouter: { describeFreeSetup: { useQuery: () => ({ data: null }) } },
    providerRouter: {
      queryProviders: {
        useQuery: () => ({
          isLoading: false,
          data: [
            {
              id: 'named',
              name: 'openai',
              baseUrl: 'https://example.invalid',
              hasApiKey: false,
              billingMode: 'metered',
              credentials: [
                { id: 'key-work', name: 'Work', configured: true },
                { id: 'key-personal', name: 'Personal', configured: true },
              ],
            },
            { id: 'virtual', name: 'custom-models', baseUrl: '', credentials: [], billingMode: 'unknown' },
          ],
        }),
      },
      createProvider: { useMutation: () => noopMutation },
      updateProvider: { useMutation: () => noopMutation },
      deleteProvider: { useMutation: () => noopMutation },
      testProvider: {
        useMutation: () => ({
          ...noopMutation,
          mutateAsync: async (input: unknown) => {
            writes.push(input);
            return { ok: true, modelCount: 2 };
          },
        }),
      },
    },
  },
}));

it('requires a selected named key for testing and syncing and hides the virtual provider', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { ProvidersTab } = await import('@/client/lilka/features/console/views/SettingsView/tabs/ProvidersTab');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ProvidersTab />));
    expect(container.textContent).not.toContain('custom-models');
    const selector = container.querySelector<HTMLSelectElement>('select[aria-label^="Chave para testar"]')!;
    expect(selector).not.toBeNull();
    expect(selector.value).toBe('');
    expect(writes).toEqual([]);
    await act(async () => {
      selector.value = 'key-personal';
      selector.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    const testButton = [...container.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent === 'Testar e sincronizar')!;
    expect(testButton.disabled).toBe(false);
    await act(async () => testButton.click());
    expect(writes).toEqual([{ id: 'named', credentialId: 'key-personal' }]);
    expect(invalidations).toBe(1);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
});
