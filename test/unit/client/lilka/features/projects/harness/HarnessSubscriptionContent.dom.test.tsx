import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

let authenticated = true;
let failed = false;
let data: any = { plan: 'free', capabilities: [] };
let checkoutCalls = 0;
let captured: any;
mock.module('@/client/lilka/contexts/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: authenticated }) }));
mock.module('@/client/lilka/service', () => ({
  codingAgentsTrpc: { cloudTasks: { subscribeAgencyCloudTasks: { useSubscription: () => ({ data: null, error: null, status: 'idle' }) } } },
  codingAgentsTrpcClient: { cloudTasks: { subscribeAgencyCloudTasks: { subscribe: () => ({ unsubscribe() {} }) } } },
  apiTrpc: {
    tenants: { createOrganization: { useMutation: () => ({ mutateAsync: async () => ({}), isPending: false, error: null }) } },
    billing: {
      entitlements: {
        useQuery: () => ({ data, isLoading: false, isError: failed, error: failed ? { message: 'network failure' } : null, refetch: async () => {} }),
      },
    },
  },
  apiTrpcClient: {
    billing: {
      checkout: {
        mutate: async () => {
          checkoutCalls++;
          return { url: 'https://example.invalid' };
        },
      },
      portal: { mutate: async () => ({ url: 'https://example.invalid' }) },
    },
  },
}));
it('keeps plan-specific benefits and flags aligned, failing closed for stale, unknown and inactive entitlements', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { useSubscription } = await import('@/client/lilka/features/billing/useSubscription');
  const { HarnessSubscriptionContent } = await import('@/client/lilka/features/projects/harness/sections/HarnessSubscriptionContent');
  function Probe() {
    captured = useSubscription();
    return <HarnessSubscriptionContent />;
  }
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const root = createRoot(host as any);
  const render = async () => {
    await act(async () => root.render(<Probe />));
  };
  try {
    data = { plan: 'plus', capabilities: ['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing'] };
    await render();
    expect(captured.canRunInCloud).toBe(true);
    expect(captured.canUseWebhooks).toBe(true);
    expect(captured.canManageSecrets).toBe(true);
    expect(captured.canShareSecrets).toBe(true);
    expect(host.textContent).toContain('Organization');
    expect(host.textContent).toContain('Pricing and billing terms to be defined');
    data = { plan: 'pro', capabilities: ['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing'] };
    await render();
    expect(captured.canRunInCloud).toBe(true);
    expect(captured.canUseWebhooks).toBe(true);
    expect(captured.canManageSecrets).toBe(true);
    expect(captured.canShareSecrets).toBe(true);
    data = { plan: 'team', capabilities: ['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing'] };
    await render();
    expect(captured.capabilities).toEqual(['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing']);
    expect(captured.isPaid).toBe(true);
    data = { plan: 'free', capabilities: ['cloud_runs', 'webhooks'] };
    await render();
    expect(captured.capabilities).toEqual([]);
    data = { plan: 'pro', capabilities: [] };
    await render();
    expect(captured.canUseWebhooks).toBe(false);
    data = { plan: 'pro', capabilities: ['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing'] };
    failed = true;
    await render();
    expect(captured.capabilities).toEqual([]);
    failed = false;
    authenticated = false;
    await render();
    expect(captured.capabilities).toEqual([]);
    expect(checkoutCalls).toBe(0);
  } finally {
    await act(async () => root.unmount());
    await browser.happyDOM.abort();
  }
});
