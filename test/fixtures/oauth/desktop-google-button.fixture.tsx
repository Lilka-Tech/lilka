import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

let auth: any;
let gisProps: any;
mock.module('@/client/lilka/contexts/AuthContext', () => ({
  useAuth: () => auth,
}));
mock.module('@/client/lilka/i18n', () => ({ t: (key: string) => key }));
mock.module('@/client/lilka/service', () => ({
  apiTrpcClient: { authRouter: {} },
}));
mock.module('@/client/lilka/config', () => ({
  resolveApiRestOrigin: () => 'https://api.lilka.invalid',
}));
mock.module('@react-oauth/google', () => ({
  GoogleLogin: (props: any) => {
    gisProps = props;
    return <button type="button">Browser GIS</button>;
  },
}));
mock.module('@/client/lilka/components/atoms/Button', () => ({
  Button: (props: any) => <button {...props} />,
}));
it('uses system browser controls in Electron, exposes cancel/reopen, and preserves browser GIS', async () => {
  const browser = new Window({ url: 'http://localhost' });
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const opened: string[] = [];
  let started = 0;
  let cancelled = 0;
  let credential = '';
  (browser as any).electronAPI = {
    isElectron: true,
    openExternal: async (url: string) => {
      opened.push(url);
      return { success: true };
    },
  };
  auth = {
    isAuthEnabled: true,
    desktopSignInPending: false,
    desktopSignInUrl: null,
    startDesktopGoogleLogin: async () => {
      started++;
    },
    cancelDesktopGoogleLogin: () => {
      cancelled++;
    },
  };
  const { createRoot } = await import('react-dom/client');
  const { GoogleSignInButton } = await import('@/client/lilka/features/account/SignInPanel');
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const root = createRoot(host as any);
  const render = async () => {
    await act(async () =>
      root.render(
        <GoogleSignInButton
          onSuccess={(value) => {
            credential = value;
          }}
          onError={() => {}}
        />,
      ),
    );
  };
  try {
    await render();
    expect(host.textContent).toContain('account.desktop.google.continue');
    expect(host.textContent).not.toContain('Browser GIS');
    await act(async () => (host.querySelector('button') as any).click());
    expect(started).toBe(1);
    auth = {
      ...auth,
      desktopSignInPending: true,
      desktopSignInUrl: 'https://api.lilka.invalid/v1/auth/desktop/login/opaque',
    };
    await render();
    const buttons = [...host.querySelectorAll('button')];
    expect(buttons[0].disabled).toBe(true);
    await act(async () => buttons[1].click());
    expect(opened).toEqual([auth.desktopSignInUrl]);
    await act(async () => buttons[2].click());
    expect(cancelled).toBe(1);
    delete (browser as any).electronAPI;
    await render();
    expect(host.textContent).toContain('Browser GIS');
    await act(async () => gisProps.onSuccess({ credential: 'browser-google-fixture' }));
    expect(credential).toBe('browser-google-fixture');
  } finally {
    await act(async () => root.unmount());
    await browser.happyDOM.abort();
  }
});
