import { expect, it, mock } from 'bun:test';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Window } from 'happy-dom';
import { act } from 'react';

let tenant = 'tenant-pro';
let captured: any;
let finishPlus: ((value: any) => void) | undefined;
mock.module('@/client/lilka/contexts/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { sub: 'same-account', email: 'same@test' }, remoteTenantId: tenant }),
}));
mock.module('@/client/lilka/service', () => ({
  apiTrpc: {
    billing: {
      entitlements: {
        useQuery: (_input: any, options: any) =>
          useQuery({
            queryKey: ['billing', 'entitlements'],
            queryFn: () =>
              tenant === 'tenant-pro'
                ? Promise.resolve({ plan: 'pro', capabilities: ['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing'] })
                : new Promise((resolve) => {
                    finishPlus = resolve;
                  }),
            ...options,
          }),
      },
    },
  },
  apiTrpcClient: {
    billing: { checkout: { mutate: async () => ({ url: 'https://example.invalid' }) }, portal: { mutate: async () => ({ url: 'https://example.invalid' }) } },
  },
}));
it('does not reuse cached Pro benefits while another organization loads and resolves Plus', async () => {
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
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Probe() {
    captured = useSubscription();
    return null;
  }
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const root = createRoot(host as any);
  const flush = async () => {
    for (let i = 0; i < 3; i++)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
      });
  };
  const render = async () => {
    await act(async () =>
      root.render(
        <QueryClientProvider client={cache}>
          <Probe />
        </QueryClientProvider>,
      ),
    );
    await flush();
  };
  try {
    await render();
    expect(captured.canUseWebhooks).toBe(true);
    expect(captured.canManageSecrets).toBe(true);
    expect(captured.canShareSecrets).toBe(true);
    tenant = 'tenant-plus';
    await render();
    expect(captured.isLoading).toBe(true);
    expect(captured.canUseWebhooks).toBe(false);
    expect(captured.canManageSecrets).toBe(false);
    expect(captured.canShareSecrets).toBe(false);
    expect(captured.canRunInCloud).toBe(false);
    await act(async () => finishPlus!({ plan: 'plus', capabilities: ['cloud_runs'] }));
    await flush();
    expect(captured.plan).toBe('plus');
    expect(captured.canRunInCloud).toBe(true);
    expect(captured.canUseWebhooks).toBe(false);
    expect(captured.canManageSecrets).toBe(false);
    expect(captured.canShareSecrets).toBe(false);
  } finally {
    await act(async () => root.unmount());
    cache.clear();
    await browser.happyDOM.abort();
  }
});
