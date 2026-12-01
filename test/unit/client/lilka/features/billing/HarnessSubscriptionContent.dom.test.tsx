import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { SubscriptionState } from '@/client/lilka/features/billing/useSubscription';

// The component reads everything it needs from the useSubscription hook, so we
// swap the hook for a controllable stub and assert on the rendered UI + actions.
let subscribeCalls = 0;
let manageCalls = 0;
let subscribeImpl: () => Promise<void> = async () => {
  subscribeCalls += 1;
};
let manageImpl: () => Promise<void> = async () => {
  manageCalls += 1;
};
let currentState: SubscriptionState;

function makeState(overrides: Partial<SubscriptionState>): SubscriptionState {
  return {
    isLoading: false,
    isError: false,
    errorMessage: null,
    plan: 'free',
    isPaid: false,
    capabilities: [],
    canUseWebhooks: false,
    canRunInCloud: false,
    canManageSecrets: false,
    canShareSecrets: false,
    subscribe: () => subscribeImpl(),
    manageBilling: () => manageImpl(),
    refresh: () => undefined,
    ...overrides,
  };
}

mock.module('@/client/lilka/features/billing/useSubscription', () => ({
  useSubscription: () => currentState,
}));

function bootDom() {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return browser;
}

beforeEach(() => {
  subscribeCalls = 0;
  manageCalls = 0;
  subscribeImpl = async () => {
    subscribeCalls += 1;
  };
  manageImpl = async () => {
    manageCalls += 1;
  };
});

afterEach(() => {
  // Reset to a clean free state between tests.
  currentState = makeState({});
});

it('renders the FREE state with Subscribe to Pro and locked paid features', async () => {
  currentState = makeState({ plan: 'free', isPaid: false });
  const browser = bootDom();
  const { HarnessSubscriptionContent } = await import('@/client/lilka/features/projects/harness/sections/HarnessSubscriptionContent');
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<HarnessSubscriptionContent />));
    expect(container.textContent).toContain('Subscribe to Pro');
    expect(container.textContent).not.toContain('Manage billing');
    // Free plan carries the "Current" badge and paid features are Locked.
    expect(container.textContent).toContain('Current');
    expect(container.textContent).toContain('Plus enables cloud execution. Pro includes Plus, managed and shared secrets, and webhook triggers.');
    expect(container.textContent).toContain('Locked');
    expect(container.textContent).not.toContain('Enabled');
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('renders the PAID state with Manage billing and enabled paid features', async () => {
  currentState = makeState({
    plan: 'pro',
    isPaid: true,
    capabilities: ['webhooks', 'cloud_runs', 'project_secrets', 'cloud_sharing'],
    canUseWebhooks: true,
    canRunInCloud: true,
    canManageSecrets: true,
    canShareSecrets: true,
  });
  const browser = bootDom();
  const { HarnessSubscriptionContent } = await import('@/client/lilka/features/projects/harness/sections/HarnessSubscriptionContent');
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<HarnessSubscriptionContent />));
    expect(container.textContent).toContain('Manage billing');
    expect(container.textContent).not.toContain('Subscribe to Pro');
    expect(container.textContent).toContain('Plus enables cloud execution. Pro includes Plus, managed and shared secrets, and webhook triggers.');
    expect(container.textContent).toContain('Enabled');
    expect(container.textContent).not.toContain('Locked');
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('shows a sign-in hint when the entitlement query errors', async () => {
  currentState = makeState({ isError: true, errorMessage: 'Sign in to view and manage your subscription.' });
  const browser = bootDom();
  const { HarnessSubscriptionContent } = await import('@/client/lilka/features/projects/harness/sections/HarnessSubscriptionContent');
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<HarnessSubscriptionContent />));
    expect(container.textContent).toContain('Sign in to view and manage your subscription.');
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('invokes subscribe() when clicking the FREE subscribe button', async () => {
  currentState = makeState({ plan: 'free', isPaid: false });
  const browser = bootDom();
  const { HarnessSubscriptionContent } = await import('@/client/lilka/features/projects/harness/sections/HarnessSubscriptionContent');
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<HarnessSubscriptionContent />));
    const button = Array.from(container.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('Subscribe to Pro'));
    expect(button).toBeTruthy();
    await act(async () => {
      (button as unknown as HTMLElement).click();
    });
    expect(subscribeCalls).toBe(1);
    expect(manageCalls).toBe(0);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('invokes manageBilling() when clicking the PAID manage button', async () => {
  currentState = makeState({ plan: 'pro', isPaid: true });
  const browser = bootDom();
  const { HarnessSubscriptionContent } = await import('@/client/lilka/features/projects/harness/sections/HarnessSubscriptionContent');
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<HarnessSubscriptionContent />));
    const button = Array.from(container.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('Manage billing'));
    expect(button).toBeTruthy();
    await act(async () => {
      (button as unknown as HTMLElement).click();
    });
    expect(manageCalls).toBe(1);
    expect(subscribeCalls).toBe(0);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('renders all three tiers (Free, Plus, Pro) so the distinction is visible', async () => {
  currentState = makeState({ plan: 'free', isPaid: false });
  const browser = bootDom();
  const { HarnessSubscriptionContent } = await import('@/client/lilka/features/projects/harness/sections/HarnessSubscriptionContent');
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<HarnessSubscriptionContent />));
    const labels = Array.from(container.querySelectorAll('article')).map((a) => a.getAttribute('aria-label'));
    expect(labels).toContain('Free');
    expect(labels).toContain('Plus');
    expect(labels).toContain('Pro');
    // Pro tagline advertises the secrets/sharing distinction over Plus.
    expect(container.textContent).toContain('managed and shared secrets');
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('on Plus, cloud execution is enabled but secrets remain locked (tier distinction)', async () => {
  currentState = makeState({ plan: 'plus', isPaid: true, capabilities: ['cloud_runs'], canRunInCloud: true, canUseWebhooks: false });
  const browser = bootDom();
  const { HarnessSubscriptionContent } = await import('@/client/lilka/features/projects/harness/sections/HarnessSubscriptionContent');
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<HarnessSubscriptionContent />));
    // The Plus card is the active one.
    const plusCard = Array.from(container.querySelectorAll('article')).find((a) => a.getAttribute('aria-label') === 'Plus');
    expect(plusCard?.textContent).toContain('Current');
    // Secrets & sharing is a Pro-only feature, so it stays Locked on Plus.
    expect(container.textContent).toContain('Managed secrets & sharing');
    expect(container.textContent).toContain('Locked');
    expect(container.textContent).toContain('Webhook triggersLocked');
    expect(container.textContent).toContain('Cloud agenciesEnabled');
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
