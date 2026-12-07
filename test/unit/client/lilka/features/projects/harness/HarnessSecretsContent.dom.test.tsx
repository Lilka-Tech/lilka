import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

let cloudVaultReady = false;
let plan = 'free';
let teamQueryEnabled = false;
let remoteError = false;
let principal = 'account-a';
let tenantId = 'tenant-a';
const writes: Array<{ name: string; input: any }> = [];
let managed: any[] = [];
let personal: any[] = [];
let grants: any[] = [];
let readbacks = 0;
const result = (data: any, error: any = null) => ({
  data,
  isLoading: false,
  error,
  refetch: async () => {
    readbacks++;
  },
});
const mutation = (name: string, apply: (input: any) => any = () => ({})) => ({
  useMutation: () => ({
    isPending: false,
    mutateAsync: async (input: any) => {
      writes.push({ name, input });
      if (remoteError) throw new Error('remote operation unavailable');
      return apply(input);
    },
  }),
});
let remoteId: string | null = null;
let projectSecrets: Array<{ id: string; name: string }> = [];

mock.module('@/client/lilka/features/billing/useSubscription', () => ({
  useSubscription: () => ({ canManageSecrets: plan === 'pro', canShareSecrets: plan === 'pro', plan, isLoading: false, isError: false }),
}));

mock.module('@/client/lilka/contexts/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: cloudVaultReady,
    isMockAuth: !cloudVaultReady,
    isAuthEnabled: true,
    user: { sub: principal, email: `${principal}@test` },
    remoteTenantId: tenantId,
    remoteSessionStatus: 'ready',
    selectRemoteTenant: async () => {},
    retryRemoteSession: () => {},
  }),
}));

mock.module('@/client/lilka/features/projects/contexts/ActiveProjectContext', () => ({
  useOptionalActiveProject: () => ({ remoteId, projectId: 'local-1' }),
}));

mock.module('@/client/lilka/service', () => ({
  codingAgentsTrpc: { cloudTasks: { subscribeAgencyCloudTasks: { useSubscription: () => ({ data: null, error: null, status: 'idle' }) } } },
  codingAgentsTrpcClient: { cloudTasks: { subscribeAgencyCloudTasks: { subscribe: () => ({ unsubscribe() {} }) } } },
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
      upsertUserProjectSecret: { useMutation: () => ({ isPending: false, mutateAsync: async () => ({}), error: null }) },
      revokeUserProjectSecret: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
      revealUserProjectSecret: { useMutation: () => ({ isPending: false, mutateAsync: async () => ({ value: 'x' }) }) },
    },
  },
  apiTrpc: {
    apps: {
      list: { useQuery: () => result([]) },
      launch: { useMutation: () => ({ mutateAsync: async () => ({}), isPending: false, error: null }) },
    },
    tenants: {
      createOrganization: { useMutation: () => ({ mutateAsync: async () => ({}), isPending: false, error: null }) },
      list: { useQuery: () => result([{ id: tenantId, name: 'Test organization', role: 'owner', status: 'active' }]) },
    },
    userRouter: { getMyProfile: { useQuery: () => result({ id: 'user-1' }) } },
    projectRouter: { listMyProjects: { useQuery: () => result([{ id: 'remote-project', ownerId: 'user-1', role: 'owner' }]) } },
    projectSecretRouter: {
      listProjectSecrets: {
        useQuery: (_input: unknown, opts?: { enabled?: boolean }) => {
          teamQueryEnabled = opts?.enabled !== false;
          return result(teamQueryEnabled ? managed : undefined, remoteError ? new Error('remote unavailable') : null);
        },
      },
      listUserProjectSecrets: { useQuery: () => result([{ id: 'personal-project-a', name: 'PROJECT_PRIVATE', status: 'active', version: 1 }]) },
      createUserProjectSecret: mutation('createUserProject', () => ({ id: 'new-user-project' })),
      revealUserProjectSecret: mutation('revealUserProject', () => ({ value: 'project-personal-value' })),
      revokeUserProjectSecret: mutation('revokeUserProject', () => ({ success: true })),
      listUserSecrets: { useQuery: () => result(personal) },
      listSecretsSharedWithMe: { useQuery: () => result([{ secretId: 'received-a', grantorUserId: 'owner-a' }]) },
      revealSharedSecret: mutation('revealShared', () => ({ value: 'received-private-value' })),
      listSecretShares: { useQuery: () => result(grants) },
      createProjectSecret: mutation('createProject', (input) => {
        const row = { id: 'managed-new', name: input.name, status: 'active', version: 1 };
        managed.push(row);
        return { id: row.id };
      }),
      createUserSecret: mutation('createUser', (input) => {
        const row = { id: 'personal-new', name: input.name, status: 'active', version: 1 };
        personal.push(row);
        return { id: row.id };
      }),
      revealProjectSecret: mutation('revealProject', () => ({ value: 'managed-private-value' })),
      revealUserSecret: mutation('revealUser', () => ({ value: 'personal-private-value' })),
      revokeProjectSecret: mutation('revokeProject', (input) => {
        managed = managed.map((row) => (row.id === input.secretId ? { ...row, status: 'revoked' } : row));
        return { success: true };
      }),
      revokeUserSecret: mutation('revokeUser', () => ({ success: true })),
      shareSecret: mutation('share', (input) => {
        grants.push({ id: 'grant-a', ...input });
        return grants[0];
      }),
      unshareSecret: mutation('unshare', () => {
        grants = [];
        return { success: true };
      }),
    },
  },
}));

let dom: Window;
let container: HTMLElement;
let root: Root;

beforeEach(() => {
  dom = new Window();
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).window = dom as any;
  (globalThis as any).document = dom.document as any;
  container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  cloudVaultReady = false;
  plan = 'free';
  teamQueryEnabled = false;
  remoteId = null;
  projectSecrets = [{ id: 's1', name: 'API_KEY' }];
  remoteError = false;
  principal = 'account-a';
  tenantId = 'tenant-a';
  writes.length = 0;
  readbacks = 0;
  grants = [];
  personal = [];
  managed = [{ id: 'tp-1', name: 'TEAM', status: 'active', version: 1 }];
});

afterEach(() => {
  act(() => root?.unmount());
});

async function renderHarnessSecrets() {
  const { HarnessSecretsContent } = await import('@/client/lilka/features/projects/harness/sections/HarnessSecretsContent');
  const { createRoot } = await import('react-dom/client');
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

it('lists team secrets for Pro when the harness project is synced to Lilka Cloud', async () => {
  plan = 'pro';
  cloudVaultReady = true;
  remoteId = 'remote-project';
  projectSecrets = [];
  await renderHarnessSecrets();
  expect(container.textContent).toContain('TEAM');
});

it('Plus preserves local CRUD and authorized read access to existing team secrets after downgrade', async () => {
  plan = 'plus';
  cloudVaultReady = true;
  remoteId = 'remote-project';
  await renderHarnessSecrets();
  expect(container.textContent).toContain('API_KEY');
  expect(container.textContent).toContain('Create');
  expect(container.textContent).toContain('TEAM');
  expect(container.textContent).toContain('requires Pro');
  expect(teamQueryEnabled).toBe(true);
});

async function flush() {
  for (let i = 0; i < 3; i++)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
}
async function click(text: string) {
  const button = [...container.querySelectorAll('button')].find((item) => item.textContent === text)!;
  expect(button).toBeTruthy();
  await act(async () => button.click());
  await flush();
}
async function edit(label: string, value: string) {
  const input = container.querySelector(`input[aria-label="${label}"]`)!;
  expect(input).toBeTruthy();
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new dom.Event('input', { bubbles: true }));
  });
}
it('operates remote project CRUD with readback and keeps a remote failure separate from the local vault', async () => {
  plan = 'pro';
  cloudVaultReady = true;
  remoteId = 'remote-project';
  await renderHarnessSecrets();
  await edit('Managed secret name', 'REMOTE_KEY');
  await edit('Managed secret value', 'private-fixture-value');
  await click('Create managed secret');
  expect(writes.at(-1)).toEqual({ name: 'createProject', input: { projectId: 'remote-project', name: 'REMOTE_KEY', value: 'private-fixture-value' } });
  expect(container.textContent).toContain('REMOTE_KEY');
  expect(readbacks).toBeGreaterThan(0);
  expect(container.textContent).not.toContain('private-fixture-value');
  const remoteSection = container.querySelector('section[aria-label="Managed cloud secrets"]')!;
  const firstReveal = [...remoteSection.querySelectorAll('button')].find((item) => item.textContent === 'Reveal')!;
  await act(async () => firstReveal.click());
  await flush();
  expect(container.textContent).toContain('managed-private-value');
  expect(writes.at(-1)).toEqual({ name: 'revealProject', input: { projectId: 'remote-project', secretId: 'tp-1' } });
  const firstRevoke = [...remoteSection.querySelectorAll('button')].find((item) => item.textContent === 'Revoke')!;
  await act(async () => firstRevoke.click());
  await flush();
  expect(writes.at(-1)?.name).toBe('revealProject');
  await click('Confirm revocation');
  expect(writes.at(-1)).toEqual({ name: 'revokeProject', input: { projectId: 'remote-project', secretId: 'tp-1' } });
  remoteError = true;
  await renderAgain();
  expect(container.textContent).toContain('remote unavailable');
  expect(container.textContent).toContain('API_KEY');
  expect(container.querySelector('input[aria-label="Project personal secret name"]')).not.toBeNull();
});
async function renderAgain() {
  const { HarnessSecretsContent } = await import('@/client/lilka/features/projects/harness/sections/HarnessSecretsContent');
  await act(async () =>
    root.render(
      <MemoryRouter>
        <HarnessSecretsContent />
      </MemoryRouter>,
    ),
  );
  await flush();
}
it('shares only owned personal cloud secrets and clears revealed values when tenant changes', async () => {
  plan = 'pro';
  cloudVaultReady = true;
  remoteId = 'remote-project';
  personal = [{ id: 'personal-a', name: 'PERSONAL', version: 1, status: 'active' }];
  await renderHarnessSecrets();
  const scope = [...container.querySelectorAll('select')].find((item) => item.parentElement?.textContent?.includes('Remote secret scope'))!;
  await act(async () => {
    scope.value = 'user';
    scope.dispatchEvent(new dom.Event('change', { bubbles: true }));
  });
  await flush();
  await click('Sharing permissions');
  const recipient = [...container.querySelectorAll('label')].find((item) => item.textContent === 'Recipient user identifier')!.querySelector('input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(recipient, 'recipient-a');
    recipient.dispatchEvent(new dom.Event('input', { bubbles: true }));
  });
  await click('Grant access');
  expect(writes.at(-1)).toEqual({ name: 'share', input: { secretId: 'personal-a', granteeUserId: 'recipient-a' } });
  await click('Remove access');
  expect(writes.at(-1)).toEqual({ name: 'unshare', input: { secretId: 'personal-a', granteeUserId: 'recipient-a' } });
  const reveal = [...container.querySelector('section[aria-label="Managed cloud secrets"]')!.querySelectorAll('button')].find(
    (item) => item.textContent === 'Reveal',
  )!;
  await act(async () => reveal.click());
  await flush();
  expect(container.textContent).toContain('personal-private-value');
  tenantId = 'tenant-b';
  await renderAgain();
  expect(container.textContent).not.toContain('personal-private-value');
});

it('allows an authorized recipient to read a shared cloud secret after downgrade without paid writes', async () => {
  plan = 'plus';
  cloudVaultReady = true;
  remoteId = 'remote-project';
  await renderHarnessSecrets();
  const scope = [...container.querySelectorAll('select')].find((item) => item.parentElement?.textContent?.includes('Remote secret scope'))!;
  await act(async () => {
    scope.value = 'shared';
    scope.dispatchEvent(new dom.Event('change', { bubbles: true }));
  });
  await flush();
  const panel = container.querySelector('section[aria-label="Managed cloud secrets"]')!;
  expect(panel.textContent).toContain('received-a');
  expect(panel.textContent).not.toContain('Create managed secret');
  const reveal = [...panel.querySelectorAll('button')].find((item) => item.textContent === 'Reveal')!;
  await act(async () => reveal.click());
  await flush();
  expect(writes.at(-1)).toEqual({ name: 'revealShared', input: { secretId: 'received-a' } });
  expect(panel.textContent).toContain('received-private-value');
});

it('uses the remote personal-project API with the linked remote project identifier', async () => {
  plan = 'plus';
  cloudVaultReady = true;
  remoteId = 'remote-project';
  await renderHarnessSecrets();
  const scope = [...container.querySelectorAll('select')].find((item) => item.parentElement?.textContent?.includes('Remote secret scope'))!;
  await act(async () => {
    scope.value = 'user_project';
    scope.dispatchEvent(new dom.Event('change', { bubbles: true }));
  });
  await flush();
  const panel = container.querySelector('section[aria-label="Managed cloud secrets"]')!;
  expect(panel.textContent).toContain('PROJECT_PRIVATE');
  const reveal = [...panel.querySelectorAll('button')].find((item) => item.textContent === 'Reveal')!;
  await act(async () => reveal.click());
  await flush();
  expect(writes.at(-1)).toEqual({ name: 'revealUserProject', input: { projectId: 'remote-project', secretId: 'personal-project-a' } });
  expect(panel.textContent).toContain('project-personal-value');
});
it('keeps long generated local credential names and their actions operable', async () => {
  const longName = `WEBHOOK_${'A'.repeat(100)}`;
  projectSecrets = [{ id: 'long-local', name: longName }];
  await renderHarnessSecrets();
  const row = [...container.querySelectorAll('li')].find((item) => item.textContent?.includes(longName))!;
  expect(row.textContent).toContain(longName);
  const actionLabels = [...row.querySelectorAll('button')].map((item) => item.textContent?.trim());
  expect(actionLabels).toContain('Reveal');
  expect(actionLabels).toContain('Revoke');
  await act(async () => [...row.querySelectorAll('button')].find((item) => item.textContent === 'Reveal')!.click());
  await flush();
  expect(row.textContent).toContain('Hide');
  expect(row.textContent).toContain('x');
});
