import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const pulled: unknown[] = [];

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      vaultProviderRouter: {
        getProviderStatuses: { invalidate: async () => {} },
        getProjectSyncStatus: { invalidate: async () => {} },
      },
      localSecretRouter: {
        listUserProjectSecrets: { invalidate: async () => {} },
        getProjectEnvInfo: { invalidate: async () => {} },
        queryScopedSecretsStatus: { invalidate: async () => {} },
      },
    }),
    vaultProviderRouter: {
      getProviderStatuses: {
        useQuery: () => ({
          data: {
            config: { default_env_provider: '1password', providers: [{ id: '1password', type: '1password_cli', enabled: true, label: '1Password' }] },
            providers: [
              {
                providerId: '1password',
                type: '1password_cli',
                label: '1Password',
                enabled: true,
                status: 'ready',
                version: '2.39.0',
                capabilities: { envSecrets: true, webLoginAutofill: true, pushSecrets: true, passwordGeneration: true },
                accounts: [{ id: 'acc-1', email: 'dev@company.com', shorthand: 'my' }],
              },
            ],
          },
          refetch: async () => {},
        }),
      },
      getProjectSyncStatus: {
        useQuery: () => ({
          data: {
            manifestPath: '/repo/.agents/secrets.yaml',
            manifestExists: true,
            entries: [
              { key: 'OPENAI_API_KEY', ref: 'op://Team/OpenAI/key', required: true, hasLocalValue: false, status: 'missing_local' },
              { key: 'STRIPE_KEY', required: false, hasLocalValue: true, status: 'unmapped_local' },
            ],
            counts: { total: 2, synced: 0, missingLocal: 1, unmappedLocal: 1, missingMapping: 0 },
          },
        }),
      },
      listVaults: { useQuery: () => ({ data: [{ id: 'v1', name: 'Team' }] }) },
      listVaultItems: { useQuery: () => ({ data: [] }) },
      listItemFields: { useQuery: () => ({ data: [] }) },
      saveProviderConfig: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
      pullProjectSecrets: {
        useMutation: () => ({
          isPending: false,
          mutate: (input: unknown) => {
            pulled.push(input);
          },
        }),
      },
      bindProjectSecret: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
      unbindProjectSecret: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
      pushProjectSecret: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
    },
  },
}));

const { VaultProviderSyncPanel } = await import('@/client/lilka/features/projects/harness/sections/VaultProviderSyncPanel');

let win: Window;
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  pulled.length = 0;
  win = new Window({ url: 'http://localhost/' });
  globalThis.window = win as unknown as Window & typeof globalThis;
  globalThis.document = win.document as unknown as Document;
  globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  await win.happyDOM.close();
});

it('renders provider status, manifest entries, and triggers batch pull', async () => {
  await act(async () => {
    root.render(<VaultProviderSyncPanel projectId="00000000-0000-4000-8000-000000000001" />);
  });

  expect(container.textContent).toContain('1Password');
  expect(container.textContent).toContain('op v2.39.0');
  expect(container.textContent).toContain('OPENAI_API_KEY');
  expect(container.textContent).toContain('op://Team/OpenAI/key');
  expect(container.textContent).toContain('STRIPE_KEY');

  const syncButton = [...container.querySelectorAll('button')].find((btn) => btn.textContent?.includes('.agents/.env'));
  expect(syncButton).toBeTruthy();
  await act(async () => {
    syncButton?.click();
  });
  expect(pulled).toEqual([{ projectId: '00000000-0000-4000-8000-000000000001' }]);
});
