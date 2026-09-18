import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Start from a clean module-mock registry so this file is order-independent
// when the whole web-harness suite runs in one process.
mock.restore();

// The web harness reuses the desktop AuthContext unchanged. These tests confirm
// its session flow resolves authenticated/unauthenticated state in a plain
// browser environment (localStorage + tRPC) with no Electron dependency —
// WHARN-02: an unauthenticated visitor must be sent to login, an authenticated
// member must be allowed through.

// Force the mock-auth path (no Google client id) so the session is resolved
// purely from browser localStorage, deterministically and offline.
mock.module('@/client/lilka/lib/env', () => ({ env: {} }));

// Neutralize the provider's side-effect tRPC calls so the test never touches
// the network; we only exercise the session-resolution state machine.
const noopMutate = () => Promise.resolve({});
const noopQuery = () => Promise.resolve({});
mock.module('@/client/lilka/service', () => ({
  setApiTokenGetter: () => {},
  apiTrpcClient: { userRouter: { getMyProfile: { query: noopQuery }, getPreferences: { query: noopQuery } } },
  trpcClient: {
    userSettingsRouter: { syncActiveAccount: { mutate: noopMutate }, queryUserSettings: { query: noopQuery } },
    notificationRouter: { getPreferences: { query: noopQuery } },
  },
}));

function installBrowser() {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    localStorage: browser.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return browser;
}

let browser: Window;

beforeEach(() => {
  browser = installBrowser();
});

afterEach(() => {
  browser.happyDOM.abort();
});

async function resolveAuth() {
  const { AuthProvider, useAuth } = await import('@/client/lilka/contexts/AuthContext');
  const { createRoot } = await import('react-dom/client');
  const { createElement } = await import('react');
  let snapshot: { isAuthenticated: boolean; isLoading: boolean; email: string | null } | null = null;
  function Probe() {
    const { isAuthenticated, isLoading, user } = useAuth();
    snapshot = { isAuthenticated, isLoading, email: user?.email ?? null };
    return null;
  }
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(createElement(AuthProvider, null, createElement(Probe))));
  await act(async () => {});
  root.unmount();
  return snapshot as unknown as { isAuthenticated: boolean; isLoading: boolean; email: string | null };
}

it('resolves an authenticated member from a stored browser session (WHARN-02 allow)', async () => {
  localStorage.setItem('lilka:mock-user', JSON.stringify({ email: 'member@lilka.local', name: 'Member', provider: 'email' }));
  const result = await resolveAuth();
  expect(result.isLoading).toBe(false);
  expect(result.isAuthenticated).toBe(true);
  expect(result.email).toBe('member@lilka.local');
});

it('resolves unauthenticated when no session is stored in the browser (WHARN-02 redirect)', async () => {
  localStorage.removeItem('lilka:mock-user');
  const result = await resolveAuth();
  expect(result.isLoading).toBe(false);
  expect(result.isAuthenticated).toBe(false);
  expect(result.email).toBeNull();
});
