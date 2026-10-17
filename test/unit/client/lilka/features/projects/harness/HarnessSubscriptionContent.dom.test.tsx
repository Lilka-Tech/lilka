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
  apiTrpc: {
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
    expect(captured.canUseWebhooks).toBe(false);
    expect(captured.canManageSecrets).toBe(false);
    expect(captured.canShareSecrets).toBe(false);
    const plus = host.querySelector('article[aria-label="Plus"]')!;
    const pro = host.querySelector('article[aria-label="Pro"]')!;
    expect(plus.textContent).toContain('Deploy agencies that run in the cloud');
    expect(plus.textContent).not.toContain('webhook');
    expect(pro.textContent).toContain('webhook');
    expect(pro.textContent).toContain('Managed secrets');
    expect(pro.textContent).not.toContain('Priority support');
    expect(plus.textContent).not.toContain('Higher compute');
    expect(host.textContent).not.toContain('$10');
    expect(host.textContent).not.toContain('$20');
    expect(host.textContent).toContain('Pricing and billing terms to be defined');
    const features = [...host.querySelectorAll('div')].find((item) => item.textContent === 'Webhook triggersLocked')!;
    expect(features).toBeTruthy();
    data = { plan: 'pro', capabilities: ['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing'] };
    await render();
    expect(captured.canRunInCloud).toBe(true);
    expect(captured.canUseWebhooks).toBe(true);
    expect(captured.canManageSecrets).toBe(true);
    expect(captured.canShareSecrets).toBe(true);
    data = { plan: 'team', capabilities: ['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing'] };
    await render();
    expect(captured.capabilities).toEqual([]);
    expect(captured.isPaid).toBe(false);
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
