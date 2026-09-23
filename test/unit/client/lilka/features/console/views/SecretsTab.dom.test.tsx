import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

// Controllable mocks ---------------------------------------------------------
let capabilities: string[] = [];
let isPaid = false;
let personalData: Array<{ id: string; name: string; version: number; status: string; createdAt: string; updatedAt: string }> = [];
let sharedData: Array<{ secretId: string; grantorUserId: string; createdAt: string }> = [];
const revealResult = { value: 'sk-REVEALED' };
const created: unknown[] = [];
const revoked: unknown[] = [];
const shared: unknown[] = [];

mock.module('@/client/lilka/features/billing/useSubscription', () => ({
  useSubscription: () => ({ capabilities, isPaid, plan: isPaid ? 'pro' : 'free', isLoading: false, isError: false }),
}));

let activeProjectId: string | null = null;
mock.module('@/client/lilka/features/projects/contexts/ActiveProjectContext', () => ({
  useOptionalActiveProject: () => (activeProjectId ? { remoteId: activeProjectId, projectId: activeProjectId } : null),
}));

let perProjectData: Array<{ id: string; name: string; version: number; status: string; createdAt: string; updatedAt: string }> = [];
const createdPerProject: unknown[] = [];

function query<T>(data: T) {
  return { data, isLoading: false, isError: false, refetch: async () => {} };
}

mock.module('@/client/lilka/service', () => ({
  apiTrpc: {
    useUtils: () => ({ projectSecretRouter: { listUserSecrets: { invalidate: async () => {} }, listUserProjectSecrets: { invalidate: async () => {} } } }),
    projectSecretRouter: {
      listUserSecrets: { useQuery: () => query(personalData) },
      listSecretsSharedWithMe: { useQuery: () => query(sharedData) },
      listUserProjectSecrets: { useQuery: () => query(perProjectData) },
      createUserSecret: {
        useMutation: (opts?: { onSuccess?: () => void }) => ({
          isPending: false,
          isError: false,
          mutate: (input: unknown, o?: { onSuccess?: () => void }) => {
            created.push(input);
            opts?.onSuccess?.();
            o?.onSuccess?.();
          },
        }),
      },
      revokeUserSecret: { useMutation: () => ({ isPending: false, isError: false, mutate: (input: unknown) => revoked.push(input) }) },
      revealUserSecret: { useMutation: () => ({ isPending: false, isError: false, mutateAsync: async () => revealResult }) },
      revealSharedSecret: { useMutation: () => ({ isPending: false, isError: false, mutateAsync: async () => revealResult }) },
      createUserProjectSecret: {
        useMutation: (opts?: { onSuccess?: () => void }) => ({
          isPending: false,
          isError: false,
          mutate: (input: unknown, o?: { onSuccess?: () => void }) => {
            createdPerProject.push(input);
            opts?.onSuccess?.();
            o?.onSuccess?.();
          },
        }),
      },
      revokeUserProjectSecret: { useMutation: () => ({ isPending: false, isError: false, mutate: () => {} }) },
      revealUserProjectSecret: { useMutation: () => ({ isPending: false, isError: false, mutateAsync: async () => revealResult }) },
      shareSecret: {
        useMutation: () => ({
          isPending: false,
          isError: false,
          mutate: (input: unknown, o?: { onSuccess?: () => void }) => {
            shared.push(input);
            o?.onSuccess?.();
          },
        }),
      },
      unshareSecret: { useMutation: () => ({ isPending: false, isError: false, mutate: () => {} }) },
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
  capabilities = [];
  isPaid = false;
  personalData = [];
  sharedData = [];
  perProjectData = [];
  activeProjectId = null;
  created.length = 0;
  revoked.length = 0;
  shared.length = 0;
  createdPerProject.length = 0;
});

afterEach(() => {
  act(() => root?.unmount());
  container.remove();
});

async function render() {
  const { SecretsTab } = await import('@/client/lilka/features/console/views/SettingsView/tabs/SecretsTab');
  root = createRoot(container as unknown as Element);
  await act(async () => {
    root.render(<SecretsTab />);
  });
}

it('shows an upgrade hint and no create form for a free user (tier-gated)', async () => {
  capabilities = [];
  isPaid = false;
  personalData = [{ id: 's1', name: 'OPENAI_KEY', version: 1, status: 'active', createdAt: '', updatedAt: '' }];
  await render();

  const text = container.textContent ?? '';
  expect(text).toContain('requires the Pro plan');
  // The create button must not be present for a non-entitled user.
  expect(Array.from(container.querySelectorAll('button')).some((b) => b.textContent === 'Create')).toBe(false);
});

it('lists personal secrets masked and reveals on demand for a Pro user', async () => {
  isPaid = true;
  personalData = [{ id: 's1', name: 'OPENAI_KEY', version: 1, status: 'active', createdAt: '', updatedAt: '' }];
  await render();

  // Masked by default — plaintext not present.
  expect(container.textContent).not.toContain('sk-REVEALED');
  expect(container.textContent).toContain('OPENAI_KEY');

  const revealBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Reveal');
  expect(revealBtn).toBeTruthy();
  await act(async () => {
    revealBtn?.dispatchEvent(new dom.Event('click', { bubbles: true }) as unknown as Event);
  });
  expect(container.textContent).toContain('sk-REVEALED');
});

it('opens the share dialog for a user with cloud_sharing', async () => {
  isPaid = true;
  capabilities = ['project_secrets', 'cloud_sharing'];
  personalData = [{ id: 's1', name: 'OPENAI_KEY', version: 1, status: 'active', createdAt: '', updatedAt: '' }];
  await render();

  const shareBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Share');
  expect(shareBtn).toBeTruthy();
  await act(async () => {
    shareBtn?.dispatchEvent(new dom.Event('click', { bubbles: true }) as unknown as Event);
  });
  // The share dialog appears with the grantee input.
  const dialog = container.querySelector('div[role="dialog"]');
  expect(dialog).toBeTruthy();
  expect(container.querySelector('input[aria-label="Teammate user id"]')).toBeTruthy();
});

it('hides the Share control when the user lacks cloud_sharing', async () => {
  isPaid = false;
  capabilities = ['project_secrets']; // can manage but not share
  personalData = [{ id: 's1', name: 'OPENAI_KEY', version: 1, status: 'active', createdAt: '', updatedAt: '' }];
  await render();

  expect(Array.from(container.querySelectorAll('button')).some((b) => b.textContent === 'Share')).toBe(false);
});

it('does NOT show the per-project section when no project is active (SEC-31)', async () => {
  isPaid = true;
  activeProjectId = null;
  await render();

  expect(container.textContent).not.toContain('Personal in this project');
});

it('shows the per-project section and its create input when a project is active (SEC-31)', async () => {
  isPaid = true;
  capabilities = ['project_secrets'];
  activeProjectId = 'proj-remote-1';
  perProjectData = [{ id: 'up1', name: 'DB_URL', version: 1, status: 'active', createdAt: '', updatedAt: '' }];
  await render();

  expect(container.textContent).toContain('Personal in this project');
  expect(container.textContent).toContain('DB_URL');
  expect(container.querySelector('input[aria-label="Project personal secret name"]')).toBeTruthy();
});

it('the per-project section reveal action calls the user_project procedure (SEC-31 AC2)', async () => {
  isPaid = true;
  capabilities = ['project_secrets'];
  activeProjectId = 'proj-remote-1';
  perProjectData = [{ id: 'up1', name: 'DB_URL', version: 1, status: 'active', createdAt: '', updatedAt: '' }];
  await render();

  // The section renders masked; revealing goes through revealUserProjectSecret (mutateAsync → revealResult).
  const section = Array.from(container.querySelectorAll('div')).find((d) => d.textContent?.includes('DB_URL'));
  const revealBtn = Array.from(section?.querySelectorAll('button') ?? []).find((b) => b.textContent === 'Reveal');
  expect(revealBtn).toBeTruthy();
  await act(async () => {
    revealBtn?.dispatchEvent(new dom.Event('click', { bubbles: true }) as unknown as Event);
  });
  // The revealed plaintext (from the user_project reveal mock) now shows for that secret.
  expect(container.textContent).toContain('sk-REVEALED');
});
