import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

let cloudVaultReady = false;
let remoteId: string | null = null;
let projectSecrets: Array<{ id: string; name: string }> = [];

mock.module('@/client/lilka/features/billing/useSubscription', () => ({
  useSubscription: () => ({ capabilities: [], isPaid: false, plan: 'free', isLoading: false, isError: false }),
}));

mock.module('@/client/lilka/contexts/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: cloudVaultReady,
    isMockAuth: !cloudVaultReady,
    isAuthEnabled: true,
  }),
}));

mock.module('@/client/lilka/features/projects/contexts/ActiveProjectContext', () => ({
  useOptionalActiveProject: () => ({ remoteId, projectId: 'local-1' }),
}));

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ localSecretRouter: { listUserProjectSecrets: { invalidate: async () => {} } } }),
    localSecretRouter: {
      listUserProjectSecrets: {
        useQuery: (_input: unknown, opts?: { enabled?: boolean }) => ({
          data: opts?.enabled === false ? undefined : projectSecrets,
          isLoading: false,
          error: null,
        }),
      },
      createUserProjectSecret: { useMutation: () => ({ isPending: false, mutateAsync: async () => ({}), error: null }) },
      revokeUserProjectSecret: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
      revealUserProjectSecret: { useMutation: () => ({ isPending: false, mutateAsync: async () => ({ value: 'x' }) }) },
    },
  },
  apiTrpc: {
    projectSecretRouter: {
      listProjectSecrets: {
        useQuery: (_input: unknown, opts?: { enabled?: boolean }) => ({
          data: opts?.enabled ? [{ id: 'tp-1', name: 'TEAM' }] : undefined,
          isLoading: false,
          error: null,
        }),
      },
    },
  },
}));

let dom: Window;
let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  dom = new Window();
  (globalThis as any).window = dom as any;
  (globalThis as any).document = dom.document as any;
  container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  cloudVaultReady = false;
  remoteId = null;
  projectSecrets = [{ id: 's1', name: 'API_KEY' }];
});

afterEach(() => {
  act(() => root?.unmount());
});

async function renderHarnessSecrets() {
  const { HarnessSecretsContent } = await import('@/client/lilka/features/projects/harness/sections/HarnessSecretsContent');
  root = createRoot(container);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/projects/local-1/harness/resources/secrets']}>
        <HarnessSecretsContent />
      </MemoryRouter>,
    );
  });
}

it('lists project secrets and create form in the harness', async () => {
  await renderHarnessSecrets();
  expect(container.textContent).toContain('API_KEY');
  expect(container.textContent).toContain('Create');
});

it('lists team secrets when the harness project is synced to Lilka Cloud', async () => {
  cloudVaultReady = true;
  remoteId = 'remote-project';
  projectSecrets = [];
  await renderHarnessSecrets();
  expect(container.textContent).toContain('TEAM');
});
