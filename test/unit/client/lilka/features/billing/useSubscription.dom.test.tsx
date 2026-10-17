import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { SubscriptionState } from '@/client/lilka/features/billing/useSubscription';

// ---- Controllable mocks ------------------------------------------------------
let isAuthenticated = true;
let entitlementsData: { plan?: string; capabilities?: string[] } | undefined;
let entitlementsIsError = false;
let entitlementsIsLoading = false;
let lastQueryOptions: { enabled?: boolean; retry?: unknown; staleTime?: number } | undefined;
let refetchCalls = 0;
let checkoutInput: unknown;
let portalInput: unknown;
let checkoutResult = { id: 'cs_test', url: 'https://checkout.example/session' };
let portalResult = { id: 'bps_test', url: 'https://billing.example/portal' };

mock.module('@/client/lilka/contexts/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated }),
}));

mock.module('@/client/lilka/service', () => ({
  apiTrpc: {
    billing: {
      entitlements: {
        useQuery: (_input: unknown, options: typeof lastQueryOptions) => {
          lastQueryOptions = options;
          return {
            data: entitlementsData,
            isError: entitlementsIsError,
            isLoading: entitlementsIsLoading,
            refetch: async () => {
              refetchCalls += 1;
            },
          };
        },
      },
    },
  },
  apiTrpcClient: {
    billing: {
      checkout: {
        mutate: async (input: unknown) => {
          checkoutInput = input;
          return checkoutResult;
        },
      },
      portal: {
        mutate: async (input: unknown) => {
          portalInput = input;
          return portalResult;
        },
      },
    },
  },
}));

// ---- Probe component that surfaces the hook's return value -------------------
let captured: SubscriptionState | undefined;

function bootDom() {
  const browser = new Window({ url: 'https://app.example.com/settings/subscription' });
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return browser;
}

async function renderHook(): Promise<{ browser: Window; root: ReturnType<typeof createRoot> }> {
  const browser = bootDom();
  const { useSubscription } = await import('@/client/lilka/features/billing/useSubscription');
  function Probe() {
    captured = useSubscription();
    return null;
  }
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(<Probe />));
  return { browser, root };
}

beforeEach(() => {
  isAuthenticated = true;
  entitlementsData = undefined;
  entitlementsIsError = false;
  entitlementsIsLoading = false;
  lastQueryOptions = undefined;
  refetchCalls = 0;
  checkoutInput = undefined;
  portalInput = undefined;
  checkoutResult = { id: 'cs_test', url: 'https://checkout.example/session' };
  portalResult = { id: 'bps_test', url: 'https://billing.example/portal' };
});

afterEach(() => {
  captured = undefined;
});

function hook(): SubscriptionState {
  if (!captured) throw new Error('hook was not captured');
  return captured;
}

it('defaults to the free plan with no capabilities when data is absent', async () => {
  const { browser, root } = await renderHook();
  try {
    expect(hook().plan).toBe('free');
    expect(hook().isPaid).toBe(false);
    expect(hook().capabilities).toEqual([]);
    expect(hook().canUseWebhooks).toBe(false);
    expect(hook().canRunInCloud).toBe(false);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('reports the known plan without granting missing effective capabilities', async () => {
  entitlementsData = { plan: 'pro', capabilities: [] };
  const { browser, root } = await renderHook();
  try {
    expect(hook().plan).toBe('pro');
    expect(hook().isPaid).toBe(true);
    expect(hook().canUseWebhooks).toBe(false);
    expect(hook().canRunInCloud).toBe(false);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('does not grant legacy paid capabilities to Free', async () => {
  entitlementsData = { plan: 'free', capabilities: ['webhooks'] };
  const { browser, root } = await renderHook();
  try {
    expect(hook().isPaid).toBe(false);
    expect(hook().capabilities).toEqual([]);
    expect(hook().canUseWebhooks).toBe(false);
    // cloud_runs / cloud_agencies were not granted.
    expect(hook().canRunInCloud).toBe(false);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('does not honor the obsolete cloud_agencies grant on Free', async () => {
  entitlementsData = { plan: 'free', capabilities: ['cloud_agencies'] };
  const { browser, root } = await renderHook();
  try {
    expect(hook().canRunInCloud).toBe(false);
    expect(hook().canUseWebhooks).toBe(false);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('gates the entitlement query on authentication', async () => {
  isAuthenticated = false;
  const { browser, root } = await renderHook();
  try {
    expect(lastQueryOptions?.enabled).toBe(false);
    expect(lastQueryOptions?.retry).toBe(false);
    expect(lastQueryOptions?.staleTime).toBe(30_000);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('enables the entitlement query when authenticated', async () => {
  isAuthenticated = true;
  const { browser, root } = await renderHook();
  try {
    expect(lastQueryOptions?.enabled).toBe(true);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('propagates loading and error flags from the query', async () => {
  entitlementsIsError = true;
  entitlementsIsLoading = true;
  const { browser, root } = await renderHook();
  try {
    expect(hook().isError).toBe(true);
    expect(hook().isLoading).toBe(true);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('subscribe() calls checkout with same-origin return urls and redirects', async () => {
  const { browser, root } = await renderHook();
  try {
    // Capture the pre-navigation return url the hook will build from window.location.
    const returnUrl = `${browser.location.origin}${browser.location.pathname}`;
    await act(async () => {
      await hook().subscribe();
    });
    expect(checkoutInput).toEqual({ successUrl: returnUrl, cancelUrl: returnUrl });
    expect(browser.location.href).toBe(checkoutResult.url);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('manageBilling() calls portal with a return url and redirects', async () => {
  const { browser, root } = await renderHook();
  try {
    const returnUrl = `${browser.location.origin}${browser.location.pathname}`;
    await act(async () => {
      await hook().manageBilling();
    });
    expect(portalInput).toEqual({ returnUrl });
    expect(browser.location.href).toBe(portalResult.url);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('refresh() triggers a refetch of the entitlement query', async () => {
  const { browser, root } = await renderHook();
  try {
    await act(async () => {
      hook().refresh();
    });
    expect(refetchCalls).toBe(1);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it.each([
  { plan: 'plus', capabilities: ['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing'], cloud: true, pro: false },
  { plan: 'pro', capabilities: ['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing'], cloud: true, pro: true },
  { plan: 'team', capabilities: ['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing'], cloud: false, pro: false },
  { plan: 'pro', capabilities: [], cloud: false, pro: false },
])('uses canonical and effective capabilities for $plan', async ({ plan, capabilities, cloud, pro }) => {
  entitlementsData = { plan, capabilities };
  const { browser, root } = await renderHook();
  try {
    expect(hook().canRunInCloud).toBe(cloud);
    expect(hook().canUseWebhooks).toBe(pro);
    expect(hook().canManageSecrets).toBe(pro);
    expect(hook().canShareSecrets).toBe(pro);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
it.each(['loading', 'error', 'signed-out'])('does not reuse cached Pro grants while %s', async (state) => {
  entitlementsData = { plan: 'pro', capabilities: ['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing'] };
  entitlementsIsLoading = state === 'loading';
  entitlementsIsError = state === 'error';
  isAuthenticated = state !== 'signed-out';
  const { browser, root } = await renderHook();
  try {
    expect(hook().capabilities).toEqual([]);
    expect(hook().canRunInCloud).toBe(false);
    expect(hook().canUseWebhooks).toBe(false);
    expect(hook().canManageSecrets).toBe(false);
    expect(hook().canShareSecrets).toBe(false);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
