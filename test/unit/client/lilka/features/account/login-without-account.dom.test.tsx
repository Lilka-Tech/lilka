import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const navigations: string[] = [];
let mockLogins = 0;
mock.module('react-router-dom', () => ({ useNavigate: () => (to: string) => navigations.push(to), Navigate: () => null }));
mock.module('@/client/lilka/contexts/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: false, isAuthEnabled: true, mockLogin: () => mockLogins++ }) }));
mock.module('@/client/lilka/features/account/SignInPanel', () => ({ LoginPageSignInForm: () => <div>Cloud sign in</div>, validateMockSignIn: () => null }));
mock.module('@/client/lilka/features/account/login-return-path', () => ({ consumeLoginReturnPath: () => '/projects/desired-local-project' }));
it('continues to the intended local route without authenticating or creating a mock user', async () => {
  const browser = new Window({ url: 'http://localhost/#/login' });
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    localStorage: browser.localStorage,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { LoginPage } = await import('@/client/lilka/features/account/LoginPage');
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    await act(async () => root.render(<LoginPage />));
    const button = [...host.querySelectorAll('button')].find((button) => /Use without an account/.test(button.textContent || ''));
    expect(button).toBeDefined();
    await act(async () => button!.click());
    expect(navigations).toEqual(['/projects/desired-local-project']);
    expect(mockLogins).toBe(0);
    expect(browser.localStorage.getItem('lilka:mock-user')).toBeNull();
    expect(browser.localStorage.getItem('lilka:api-auth-session')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    await browser.happyDOM.abort();
  }
});
