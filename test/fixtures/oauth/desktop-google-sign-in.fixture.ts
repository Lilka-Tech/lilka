import { expect, it, mock } from 'bun:test';

mock.module('@/client/lilka/config', () => ({
  resolveApiRestOrigin: () => 'https://api.lilka.invalid',
}));
mock.module('@/client/lilka/service', () => ({
  apiTrpcClient: { authRouter: {} },
}));
const { createDesktopPkce, desktopGoogleLoginUrl, DesktopSignInError, runDesktopGoogleSignIn } = await import(
  '@/client/lilka/features/account/desktop-google-sign-in'
);
const session = {
  accessToken: 'synthetic-access',
  refreshToken: 'synthetic-refresh',
  expiresIn: 3600,
  refreshExpiresIn: 7200,
  user: {
    sub: 'synthetic-subject',
    name: 'Fixture',
    email: 'fixture@example.invalid',
    picture: null,
  },
};
it('creates independent 256-bit PKCE verifiers and an S256 challenge', async () => {
  const first = await createDesktopPkce();
  const second = await createDesktopPkce();
  expect(first.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(first.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(first.verifier).not.toBe(second.verifier);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(first.verifier)));
  const expected = btoa(String.fromCharCode(...hash))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
  expect(first.challenge).toBe(expected);
});
it('opens only an opaque request URL and exchanges the verifier in a request body while polling serially', async () => {
  let now = 1000;
  let starts: any;
  const exchanges: any[] = [];
  const urls: string[] = [];
  let pauses = 0;
  let pending = '';
  const result = await runDesktopGoogleSignIn(
    new AbortController().signal,
    (url) => {
      pending = url;
    },
    {
      now: () => now,
      start: async (input) => {
        starts = input;
        return {
          requestId: 'opaque-request',
          expiresAt: new Date(6000).toISOString(),
        };
      },
      open: async (url) => {
        urls.push(url);
      },
      exchange: async (input) => {
        exchanges.push(input);
        return exchanges.length === 1 ? { ready: false } : { ready: true, session };
      },
      pause: async (_signal, ms) => {
        pauses++;
        now += ms;
      },
    },
  );
  expect(result).toEqual(session);
  expect(urls).toEqual(['https://api.lilka.invalid/v1/auth/desktop/login/opaque-request']);
  expect(pending).toBe(urls[0]);
  expect(Object.keys(starts)).toEqual(['codeChallenge']);
  expect(exchanges).toHaveLength(2);
  expect(exchanges[0]).toEqual(exchanges[1]);
  expect(urls[0]).not.toContain(exchanges[0].codeVerifier);
  expect(urls[0]).not.toContain(session.accessToken);
  expect(pauses).toBe(1);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(exchanges[0].codeVerifier)));
  expect(starts.codeChallenge).toBe(
    btoa(String.fromCharCode(...hash))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, ''),
  );
});
it('discards a completed exchange when cancellation happened during I/O', async () => {
  const controller = new AbortController();
  let finish: ((value: any) => void) | undefined;
  const operation = runDesktopGoogleSignIn(controller.signal, () => {}, {
    start: async () => ({
      requestId: 'cancelled-request',
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    }),
    open: async () => {},
    exchange: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  }).catch((error) => error);
  while (!finish) await new Promise((resolve) => setTimeout(resolve, 1));
  controller.abort();
  finish({ ready: true, session });
  const result = await operation;
  expect(result.name).toBe('AbortError');
});
it('expires within the bounded request lifetime instead of polling indefinitely', async () => {
  let now = 1000;
  let reads = 0;
  const operation = runDesktopGoogleSignIn(new AbortController().signal, () => {}, {
    now: () => now,
    start: async () => ({
      requestId: 'expired-request',
      expiresAt: new Date(2000).toISOString(),
    }),
    open: async () => {},
    exchange: async () => {
      reads++;
      return { ready: false };
    },
    pause: async (_signal, ms) => {
      now += ms;
    },
  });
  await expect(operation).rejects.toMatchObject({ reason: 'expired' });
  expect(reads).toBe(1);
});
it('never begins a cancelled operation and rejects insecure external origins', async () => {
  let started = false;
  const controller = new AbortController();
  controller.abort();
  await expect(
    runDesktopGoogleSignIn(controller.signal, () => {}, {
      start: async () => {
        started = true;
        throw new Error('unexpected');
      },
    }),
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(started).toBe(false);
  expect(() => desktopGoogleLoginUrl('request', 'http://example.invalid')).toThrow(DesktopSignInError);
  expect(desktopGoogleLoginUrl('request', 'http://127.0.0.1:3001')).toBe('http://127.0.0.1:3001/v1/auth/desktop/login/request');
});
