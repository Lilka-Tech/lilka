import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

let path = '/projects';
let providers: any[] = [{ hasApiKey: true }];
const navigations: string[] = [];
mock.module('@/client/lilka/contexts/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: false, isLoading: false }) }));
mock.module('react-router-dom', () => ({
  useLocation: () => ({ pathname: path, search: '', hash: '' }),
  useNavigate: () => (to: string) => navigations.push(to),
}));
mock.module('@/client/lilka/service', () => ({
  trpc: { providerRouter: { queryProviders: { useQuery: () => ({ data: providers, isLoading: false, isFetching: false, isError: false }) } } },
}));
it('opens local work without login and retains provider setup independently of account authentication', async () => {
  const browser = new Window({ url: 'http://localhost' });
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { AppStartupRedirect } = await import('@/client/lilka/layouts/AppShell/AppStartupRedirect');
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    await act(async () => root.render(<AppStartupRedirect />));
    expect(navigations).toEqual([]);
    providers = [];
    await act(async () => root.render(<AppStartupRedirect />));
    expect(navigations.at(-1)).toContain('section=providers');
    expect(navigations).not.toContain('/login');
    navigations.length = 0;
    path = '/login';
    await act(async () => root.render(<AppStartupRedirect />));
    expect(navigations).toEqual([]);
    expect(browser.localStorage.getItem('lilka:mock-user')).toBeNull();
    expect(browser.localStorage.getItem('lilka:api-auth-session')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    await browser.happyDOM.abort();
  }
});
