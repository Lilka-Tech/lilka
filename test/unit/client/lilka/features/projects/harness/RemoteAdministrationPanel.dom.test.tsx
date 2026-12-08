import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

let plan = 'plus';
let status = 'ready';
let failed = false;
const calls: any[] = [];
mock.module('@/client/lilka/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { sub: 'account-a', email: 'a@test' },
    isAuthenticated: true,
    isMockAuth: false,
    remoteTenantId: 'tenant-a',
    remoteSessionStatus: status,
    selectRemoteTenant: async () => {},
    retryRemoteSession: () => {},
  }),
}));
mock.module('@/client/lilka/features/billing/useSubscription', () => ({
  useSubscription: () => ({ canRunInCloud: plan === 'plus' || plan === 'pro', canUseWebhooks: plan === 'pro', canManageSecrets: plan === 'pro' }),
}));
mock.module('@/client/lilka/service', () => ({
  codingAgentsTrpc: { cloudTasks: { subscribeAgencyCloudTasks: { useSubscription: () => ({ data: null, error: null, status: 'idle' }) } } },
  codingAgentsTrpcClient: { cloudTasks: { subscribeAgencyCloudTasks: { subscribe: () => ({ unsubscribe() {} }) } } },
  apiTrpc: {
    apps: {
      list: { useQuery: () => ({ data: [], refetch: async () => {}, error: null }) },
      launch: { useMutation: () => ({ mutateAsync: async () => ({}), isPending: false, error: null }) },
    },
    tenants: {
      createOrganization: { useMutation: () => ({ mutateAsync: async () => ({}), isPending: false, error: null }) },
      list: {
        useQuery: () => ({ data: [{ id: 'tenant-a', name: 'Test organization', role: 'owner', status: 'active' }], refetch: async () => {}, error: null }),
      },
    },
  },
  trpc: {
    localSecretRouter: { listUserProjectSecrets: { useQuery: () => ({ data: [{ id: 'local-secret-a', name: 'LOCAL_WORKER_KEY' }] }) } },
    remoteAdminRouter: {
      execute: {
        useMutation: () => ({
          isPending: false,
          mutateAsync: async (input: any) => {
            calls.push(input);
            if (failed) throw new Error('remote unavailable');
            switch (input.input.action) {
              case 'getSecretMaintenanceStatus':
                return {
                  counts: { reserved: 2, promoted: 3, retired: 4 },
                  cleanupFailures: 1,
                  lastCheckedAt: '2026-10-17T12:00:00Z',
                  vaultRef: 'NEVER_RENDER_REF',
                };
              case 'listSecrets':
                return [{ id: 'cloud-secret-a', name: 'WORKER_KEY', status: 'active' }];
              case 'listDeployments':
                return [{ id: 'deployment-a', name: 'Deployment A' }];
              case 'listRevisions':
                return [{ id: 'revision-a', revision: 1 }];
              case 'list':
                return [{ id: 'webhook-a', publicId: 'public-a', status: 'active' }];
              case 'listRuns':
                return [{ id: 'run-a', status: 'queued' }];
              case 'create':
              case 'rotate':
                return { endpoint: { id: 'webhook-a' }, credentialRef: 'local-vault-id', credentialName: 'WEBHOOK_LOCAL' };
              default:
                return { id: 'result-a' };
            }
          },
        }),
      },
    },
  },
}));
it('uses authenticated desktop administration without credential arguments, respects Plus/Pro and preserves run idempotency', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { RemoteAdministrationPanel } = await import('@/client/lilka/features/projects/harness/sections/RemoteAdministrationPanel');
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const root = createRoot(host as any);
  const projectId = '12345678-1234-1234-1234-123456789abc';
  const flush = async () => {
    for (let i = 0; i < 3; i++)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
      });
  };
  const render = async () => {
    await act(async () => root.render(<RemoteAdministrationPanel projectId={projectId} remoteProjectId="remote-project-a" />));
    await flush();
  };
  const button = (text: string) => [...host.querySelectorAll('button')].find((item) => item.textContent === text)!;
  const click = async (text: string) => {
    expect(button(text)).toBeTruthy();
    await act(async () => button(text).click());
    await flush();
  };
  const select = async (prefix: string, value: string) => {
    const field = [...host.querySelectorAll('label')]
      .find((item) => item.querySelector('select') && item.textContent?.startsWith(prefix))!
      .querySelector('select')!;
    await act(async () => {
      field.value = value;
      field.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    await flush();
  };
  try {
    calls.length = 0;
    await render();
    expect(calls).toEqual([]);
    const header = [...host.querySelectorAll('button')].find((item) => item.textContent?.includes('Cloud execution and webhooks'))!;
    await act(async () => header.click());
    await flush();
    await click('Credential maintenance');
    expect(host.textContent).toContain('Cleanup failures');
    expect(host.textContent).toContain('2026-10-17T12:00:00Z');
    expect(host.textContent).not.toContain('NEVER_RENDER_REF');
    await click('Load cloud secrets');
    expect(host.textContent).toContain('cloud-secret-a');
    expect(host.textContent).toContain('Separate from managed project secrets');
    await select('Local credential', 'local-secret-a');
    expect(button('Rotate from selected local credential').disabled).toBe(true);
    expect(host.querySelector('textarea')?.closest('label')?.textContent).toContain('Bindings');
    await click('Load deployments');
    expect(calls.at(-1)).toEqual({ projectId, group: 'cloud', input: { action: 'listDeployments' } });
    await select('Deployment', 'deployment-a');
    await click('Load revisions');
    await select('Deployment revision', 'revision-a');
    expect(button('Create webhook from selected revision').disabled).toBe(true);
    await click('Start cloud run');
    await click('Start cloud run');
    const runs = calls.filter((call) => call.input.action === 'createRun');
    expect(runs).toHaveLength(2);
    expect(runs[0].input.requestKey).toBe(runs[1].input.requestKey);
    expect(runs[0]).toMatchObject({ projectId, group: 'cloud', input: { deploymentId: 'deployment-a', input: {} } });
    plan = 'pro';
    await render();
    await click('Rotate from selected local credential');
    expect(calls.find((call) => call.input.action === 'rotateSecret')).toEqual({
      projectId,
      group: 'cloud',
      input: { action: 'rotateSecret', secretId: 'cloud-secret-a', localSecretRef: 'local-secret-a' },
    });
    expect(button('Create webhook from selected revision').disabled).toBe(false);
    await click('Create webhook from selected revision');
    expect(calls.find((call) => call.input.action === 'create')).toEqual({
      projectId,
      group: 'webhook',
      input: { action: 'create', deploymentRevisionId: 'revision-a', provider: 'generic', mapping: {} },
    });
    await select('Webhook endpoint', 'webhook-a');
    expect(button('Rotate signing credential').disabled).toBe(true);
    const confirmation = host.querySelector('input[type="checkbox"]')!;
    await act(async () => (confirmation as any).click());
    await flush();
    await click('Rotate signing credential');
    expect(calls.at(-1)).toEqual({ projectId, group: 'webhook', input: { action: 'rotate', id: 'webhook-a', overlapSeconds: 0 } });
    expect(JSON.stringify(calls)).not.toContain('accessToken');
    expect(JSON.stringify(calls)).not.toContain('tenantId');
    expect(JSON.stringify(calls)).not.toContain('refreshToken');
    expect(host.textContent).toContain('local-vault-id');
    expect(host.textContent).toContain('WEBHOOK_LOCAL');
    failed = true;
    await click('Load deployments');
    expect(host.textContent).toContain('remote unavailable');
    failed = false;
    status = 'disconnected';
    await render();
    const before = calls.length;
    await click('Load deployments');
    expect(calls).toHaveLength(before);
  } finally {
    await act(async () => root.unmount());
    await browser.happyDOM.abort();
  }
});
