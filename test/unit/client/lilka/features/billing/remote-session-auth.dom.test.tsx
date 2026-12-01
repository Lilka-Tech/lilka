import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const calls: Array<{ kind: string; input: any }> = [];
let profileId = 'internal-a';
let profileFailure = false;
let preferencesEnabled = false;
let finishPreferencesA: ((value: any) => void) | undefined;
let rejectRefreshA: ((error: any) => void) | undefined;
let finishRefreshA: ((value: any) => void) | undefined;
let refreshCalls: string[] = [];
let captured: any;
let desktopSignal: AbortSignal | undefined;
let finishDesktop: ((value: any) => void) | undefined;
mock.module('@/client/lilka/features/account/desktop-google-sign-in', () => ({
  runDesktopGoogleSignIn: (signal: AbortSignal, pending: (url: string) => void) => {
    desktopSignal = signal;
    pending('https://api.lilka.invalid/v1/auth/desktop/login/opaque');
    return new Promise((resolve) => {
      finishDesktop = resolve;
    });
  },
}));
let installedGetter: (() => Promise<string | null>) | undefined;
const response = (suffix: string) => ({
  accessToken: `access-${suffix}`,
  refreshToken: `refresh-${suffix}`,
  expiresIn: 3600,
  refreshExpiresIn: 7200,
  user: {
    sub: `subject-${suffix}`,
    email: `${suffix}@test`,
    name: suffix,
    picture: null,
  },
});
mock.module('@/client/lilka/lib/env', () => ({
  env: { VITE_GOOGLE_CLIENT_ID: '' },
}));
mock.module('@/client/lilka/service', () => ({
  setApiTokenGetter: (getter: any) => {
    installedGetter = getter;
  },
  trpcClient: {
    remoteSessionRouter: {
      syncSession: {
        mutate: async (input: any) => {
          calls.push({ kind: 'session', input });
          return { ready: !!input.accessToken && !!input.tenantId };
        },
      },
    },
    userSettingsRouter: {
      syncActiveAccount: {
        mutate: async (input: any) => {
          calls.push({ kind: 'account', input });
        },
      },
      saveRemotePreferences: {
        mutate: async (input: any) => {
          calls.push({ kind: 'savePreferences', input });
          return { id: 'local' };
        },
      },
      updateUserSettings: {
        mutate: async (input: any) => {
          calls.push({ kind: 'updateLocalPreferences', input });
        },
      },
      queryUserSettings: {
        query: async () => {
          if (!preferencesEnabled) throw new Error('no preferences fixture');
          return { id: 'local', defaultTemperature: 0.7, defaultTimeout: 30000 };
        },
      },
    },
    notificationRouter: { getPreferences: { query: async () => null }, updatePreferences: { mutate: async () => {} } },
  },
  apiTrpcClient: {
    userRouter: {
      getPreferences: {
        query: async () =>
          profileId === 'internal-a'
            ? new Promise((resolve) => {
                finishPreferencesA = resolve;
              })
            : { revision: 2, preferences: null, defaultTemperature: 0.2, defaultTimeout: 30000 },
      },
      updatePreferences: {
        mutate: async (input: any) => {
          calls.push({ kind: 'pushPreferences', input });
          return { revision: 3 };
        },
      },
      getMyProfile: {
        query: async () => {
          calls.push({ kind: 'profile', input: profileId });
          if (profileFailure) throw Object.assign(new Error('unavailable'), { data: { httpStatus: 503 } });
          return { id: profileId, displayName: profileId };
        },
      },
    },
    authRouter: {
      refreshSession: {
        mutate: async (input: any) => {
          refreshCalls.push(input.refreshToken);
          if (input.refreshToken === 'refresh-a')
            return new Promise((resolve, reject) => {
              rejectRefreshA = reject;
              finishRefreshA = resolve;
            });
          return response('b');
        },
      },
      signInWithGoogle: { mutate: async () => response('b') },
      signOut: {
        mutate: async (input: any) => {
          calls.push({ kind: 'signOut', input });
        },
      },
    },
  },
}));
function stored(suffix: string, expired = false) {
  return {
    ...response(suffix),
    accessTokenExpiresAt: Date.now() + (expired ? -1000 : 3600000),
    refreshTokenExpiresAt: Date.now() + 7200000,
  };
}
async function setup(expired = false, preferences = false) {
  preferencesEnabled = preferences;
  profileFailure = false;
  finishPreferencesA = undefined;
  rejectRefreshA = undefined;
  calls.length = 0;
  profileId = 'internal-a';
  refreshCalls = [];
  finishRefreshA = undefined;
  const browser = new Window({ url: 'http://localhost' });
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    localStorage: browser.localStorage,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  browser.localStorage.setItem('lilka:api-auth-session', JSON.stringify(stored('a', expired)));
  browser.localStorage.setItem('lilka:active-tenant-id', 'tenant-a');
  const { createRoot } = await import('react-dom/client');
  const { AuthProvider, useAuth } = await import('@/client/lilka/contexts/AuthContext');
  function Probe() {
    captured = useAuth();
    return <div>{captured.remoteSessionStatus}</div>;
  }
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const root = createRoot(host as any);
  const flush = async () => {
    for (let i = 0; i < 4; i++)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
      });
  };
  await act(async () =>
    root.render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    ),
  );
  await flush();
  const close = async () => {
    await act(async () => root.unmount());
    await browser.happyDOM.abort();
  };
  return { browser, host, flush, close };
}
it('restores a real API session without Google UI config, binds account before transport, and clears on tenant switch/logout', async () => {
  const ui = await setup();
  try {
    expect(captured.user.sub).toBe('subject-a');
    expect(captured.isMockAuth).toBe(false);
    expect(captured.remoteSessionStatus).toBe('ready');
    const bound = calls.findIndex((call) => call.kind === 'account' && call.input.userId === 'internal-a');
    const installed = calls.findIndex((call) => call.kind === 'session' && call.input.accessToken === 'access-a');
    expect(bound).toBeGreaterThan(-1);
    expect(installed).toBeGreaterThan(bound);
    const revisions = calls.filter((call) => call.kind === 'session').map((call) => call.input.clientRevision);
    expect(revisions.every((revision, index) => index === 0 || revision > revisions[index - 1])).toBe(true);
    calls.length = 0;
    await act(async () => captured.selectRemoteTenant('tenant-b'));
    await ui.flush();
    expect(calls[0]).toMatchObject({
      kind: 'session',
      input: { accessToken: null, tenantId: null },
    });
    expect(captured.remoteTenantId).toBe('tenant-b');
    expect(calls.some((call) => call.kind === 'session' && call.input.tenantId === 'tenant-b' && call.input.accessToken === 'access-a')).toBe(true);
    calls.length = 0;
    await act(async () => captured.logout());
    await ui.flush();
    expect(captured.user).toBeNull();
    expect(captured.isAuthenticated).toBe(false);
    expect(captured.remoteSessionStatus).toBe('disconnected');
    expect(ui.browser.localStorage.getItem('lilka:api-auth-session')).toBeNull();
    expect(calls[0]).toMatchObject({
      kind: 'session',
      input: { accessToken: null, tenantId: null },
    });
    expect(await installedGetter!()).toBeNull();
  } finally {
    await ui.close();
  }
});
it('does not resurrect A or poison refresh B when account changes while A refresh is pending', async () => {
  const ui = await setup(true);
  try {
    expect(refreshCalls).toEqual(['refresh-a']);
    profileId = 'internal-b';
    ui.browser.localStorage.setItem('lilka:api-auth-session', JSON.stringify(stored('b', true)));
    await act(async () =>
      window.dispatchEvent(
        new ui.browser.StorageEvent('storage', {
          key: 'lilka:api-auth-session',
        }),
      ),
    );
    await ui.flush();
    expect(refreshCalls).toContain('refresh-b');
    expect(captured.user.sub).toBe('subject-b');
    await act(async () => finishRefreshA!(response('a')));
    await ui.flush();
    expect(captured.user.sub).toBe('subject-b');
    expect(captured.remoteSessionStatus).toBe('ready');
    expect(await captured.getAccessToken()).toBe('access-b');
    expect(JSON.parse(ui.browser.localStorage.getItem('lilka:api-auth-session')!).user.sub).toBe('subject-b');
  } finally {
    await ui.close();
  }
});
it('logout during refresh prevents a late response restoring the session', async () => {
  const ui = await setup(true);
  try {
    await act(async () => captured.logout());
    await ui.flush();
    await act(async () => finishRefreshA!(response('a')));
    await ui.flush();
    expect(captured.user).toBeNull();
    expect(captured.isAuthenticated).toBe(false);
    expect(ui.browser.localStorage.getItem('lilka:api-auth-session')).toBeNull();
    expect(calls.filter((call) => call.kind === 'session' && call.input.accessToken)).toEqual([]);
  } finally {
    await ui.close();
  }
});

it('adopts a completed desktop exchange and clears pending state', async () => {
  const ui = await setup();
  try {
    let operation!: Promise<void>;
    await act(async () => {
      operation = captured.startDesktopGoogleLogin();
    });
    await ui.flush();
    expect(captured.desktopSignInPending).toBe(true);
    expect(captured.desktopSignInUrl).toContain('/desktop/login/opaque');
    expect(captured.user.sub).toBe('subject-a');
    await act(async () => {
      finishDesktop!(response('desktop'));
      await operation;
    });
    expect(captured.user.sub).toBe('subject-desktop');
    expect(captured.desktopSignInPending).toBe(false);
    expect(captured.desktopSignInUrl).toBe(null);
    expect(JSON.parse(ui.browser.localStorage.getItem('lilka:api-auth-session')!).accessToken).toBe('access-desktop');
  } finally {
    await ui.close();
  }
});
it('logout aborts a pending native exchange and rejects its late session', async () => {
  const ui = await setup();
  try {
    let operation!: Promise<void>;
    await act(async () => {
      operation = captured.startDesktopGoogleLogin();
    });
    await ui.flush();
    await act(async () => {
      await captured.logout();
    });
    expect(desktopSignal!.aborted).toBe(true);
    await act(async () => {
      finishDesktop!(response('late-desktop'));
      await operation;
    });
    expect(captured.isAuthenticated).toBe(false);
    expect(captured.user).toBe(null);
    expect(captured.desktopSignInPending).toBe(false);
    expect(ui.browser.localStorage.getItem('lilka:api-auth-session')).toBe(null);
  } finally {
    await ui.close();
  }
});
it('unmount aborts native exchange and prevents a late storage write', async () => {
  const ui = await setup();
  let operation!: Promise<void>;
  await act(async () => {
    operation = captured.startDesktopGoogleLogin();
  });
  await ui.flush();
  await ui.close();
  expect(desktopSignal!.aborted).toBe(true);
  finishDesktop!(response('unmounted'));
  await operation;
  expect(JSON.parse(ui.browser.localStorage.getItem('lilka:api-auth-session')!).accessToken).toBe('access-a');
});

it('external tenant change cancels native exchange before a late session can be adopted', async () => {
  const ui = await setup();
  try {
    let operation!: Promise<void>;
    await act(async () => {
      operation = captured.startDesktopGoogleLogin();
    });
    await ui.flush();
    await act(async () => {
      ui.browser.localStorage.setItem('lilka:active-tenant-id', 'tenant-external');
      ui.browser.dispatchEvent(
        new ui.browser.StorageEvent('storage', {
          key: 'lilka:active-tenant-id',
        }),
      );
    });
    expect(desktopSignal!.aborted).toBe(true);
    await act(async () => {
      finishDesktop!(response('late-tenant'));
      await operation;
    });
    expect(captured.user.sub).toBe('subject-a');
    expect(captured.desktopSignInPending).toBe(false);
    expect(JSON.parse(ui.browser.localStorage.getItem('lilka:api-auth-session')!).accessToken).toBe('access-a');
  } finally {
    await ui.close();
  }
});
it('retries an already ready session without losing tenant or leaving controls disconnected', async () => {
  const ui = await setup();
  try {
    expect(captured.remoteSessionStatus).toBe('ready');
    calls.length = 0;
    await act(async () => captured.retryRemoteSession());
    await ui.flush();
    expect(captured.remoteSessionStatus).toBe('ready');
    expect(captured.remoteTenantId).toBe('tenant-a');
    expect(ui.browser.localStorage.getItem('lilka:active-tenant-id')).toBe('tenant-a');
    expect(calls.filter((call) => call.kind === 'session').map((call) => Boolean(call.input.accessToken))).toEqual([false, true]);
    const revisions = calls.filter((call) => call.kind === 'session' || call.kind === 'account').map((call) => call.input.clientRevision);
    expect(revisions.every((revision, index) => index === 0 || revision > revisions[index - 1])).toBe(true);
  } finally {
    await ui.close();
  }
});

it('revokes local principal A before profile B lookup, even when that API lookup fails', async () => {
  const ui = await setup();
  try {
    expect(calls.filter((call) => call.kind === 'account').at(-1)?.input.userId).toBe('internal-a');
    calls.length = 0;
    profileId = 'internal-b';
    profileFailure = true;
    ui.browser.localStorage.setItem('lilka:api-auth-session', JSON.stringify(stored('b')));
    await act(async () => window.dispatchEvent(new ui.browser.StorageEvent('storage', { key: 'lilka:api-auth-session' })));
    await ui.flush();
    expect(captured.user.sub).toBe('subject-b');
    expect(captured.remoteSessionStatus).toBe('error');
    expect(calls.filter((call) => call.kind === 'account').at(-1)?.input.userId).toBeNull();
    expect(calls.findIndex((call) => call.kind === 'account' && call.input.userId === null)).toBeLessThan(calls.findIndex((call) => call.kind === 'profile'));
    expect(calls.some((call) => call.kind === 'session' && call.input.accessToken)).toBe(false);
  } finally {
    await ui.close();
  }
});

it('discards late preference response A after storage switches to B', async () => {
  const ui = await setup(false, true);
  try {
    expect(finishPreferencesA).toBeDefined();
    const lateA = finishPreferencesA!;
    profileId = 'internal-b';
    ui.browser.localStorage.setItem('lilka:api-auth-session', JSON.stringify(stored('b')));
    await act(async () => window.dispatchEvent(new ui.browser.StorageEvent('storage', { key: 'lilka:api-auth-session' })));
    await ui.flush();
    expect(calls.filter((call) => call.kind === 'savePreferences').map((call) => call.input.defaultTemperature)).toEqual([0.2]);
    await act(async () => lateA({ revision: 77, preferences: null, defaultTemperature: 0.99 }));
    await ui.flush();
    expect(calls.filter((call) => call.kind === 'savePreferences').map((call) => call.input.defaultTemperature)).toEqual([0.2]);
    expect(captured.user.sub).toBe('subject-b');
  } finally {
    await ui.close();
  }
});

it.each([503, 'network', 'timeout'] as const)('preserves renewable session on transient refresh %s and recovers on retry', async (failure) => {
  const ui = await setup(true);
  try {
    const error = failure === 503 ? Object.assign(new Error('service unavailable'), { data: { httpStatus: 503 } }) : new Error(failure);
    await act(async () => rejectRefreshA!(error));
    await ui.flush();
    expect(captured.user.sub).toBe('subject-a');
    expect(captured.isAuthenticated).toBe(true);
    expect(captured.remoteSessionStatus).toBe('error');
    expect(calls.some((call) => call.kind === 'session' && call.input.accessToken)).toBe(false);
    expect(JSON.parse(ui.browser.localStorage.getItem('lilka:api-auth-session')!).refreshToken).toBe('refresh-a');
    let retry!: Promise<string | null>;
    await act(async () => {
      retry = captured.getAccessToken();
    });
    expect(refreshCalls).toEqual(['refresh-a', 'refresh-a']);
    await act(async () => finishRefreshA!(response('a')));
    expect(await retry).toBe('access-a');
    await ui.flush();
    expect(captured.remoteSessionStatus).toBe('ready');
  } finally {
    await ui.close();
  }
});

it.each([401, 403])('clears rejected refresh credentials on %s', async (httpStatus) => {
  const ui = await setup(true);
  try {
    await act(async () => rejectRefreshA!(Object.assign(new Error('refresh rejected'), { data: { httpStatus } })));
    await ui.flush();
    expect(captured.user).toBeNull();
    expect(captured.isAuthenticated).toBe(false);
    expect(await captured.getAccessToken()).toBeNull();
    expect(ui.browser.localStorage.getItem('lilka:api-auth-session')).toBeNull();
    expect(calls.filter((call) => call.kind === 'account').at(-1)?.input.userId).toBeNull();
  } finally {
    await ui.close();
  }
});

it('storage clear revokes both renderer session and local account principal', async () => {
  const ui = await setup();
  try {
    ui.browser.localStorage.clear();
    await act(async () => window.dispatchEvent(new ui.browser.StorageEvent('storage', { key: null })));
    await ui.flush();
    expect(captured.user).toBeNull();
    expect(captured.isAuthenticated).toBe(false);
    expect(await captured.getAccessToken()).toBeNull();
    expect(calls.filter((call) => call.kind === 'account').at(-1)?.input.userId).toBeNull();
  } finally {
    await ui.close();
  }
});
