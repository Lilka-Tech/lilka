import { expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { getOAuthConfig } from '@/server/lilka/oauth-connections/domain/config/oauth-providers.config';
import { OAuthFlowService } from '@/server/lilka/oauth-connections/domain/services/oauth-flow.service';

const logger = { info() {}, warn() {} } as any;
it('retains early callback, enforces PKCE/state/path and consumes the code once', async () => {
  const config = getOAuthConfig('openai')!,
    original = config.tokenUrl;
  let calls = 0,
    body!: URLSearchParams,
    release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const issuer = Bun.serve({
    port: 0,
    async fetch(req) {
      calls++;
      body = new URLSearchParams(await req.text());
      await gate;
      return Response.json({
        access_token: 'synthetic-access',
        refresh_token: 'synthetic-refresh',
        expires_in: 3600,
      });
    },
  });
  const service = new OAuthFlowService(logger);
  try {
    config.tokenUrl = `http://127.0.0.1:${issuer.port}/token`;
    const { authUrl } = await service.initiateFlow('openai');
    const authorize = new URL(authUrl!),
      redirect = new URL(authorize.searchParams.get('redirect_uri')!);
    redirect.hostname = '127.0.0.1';
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
    const invalid = new URL(redirect);
    invalid.searchParams.set('code', 'synthetic-code');
    invalid.searchParams.set('state', 'wrong');
    expect((await fetch(invalid)).status).toBe(400);
    const wrongPath = new URL(invalid);
    wrongPath.pathname += '-suffix';
    expect((await fetch(wrongPath)).status).toBe(404);
    const callback = new URL(redirect);
    callback.searchParams.set('state', authorize.searchParams.get('state')!);
    callback.searchParams.set('code', 'synthetic-code');
    const first = fetch(callback);
    for (let n = 0; n < 100 && !calls; n++) await Bun.sleep(2);
    expect((await fetch(callback)).status).toBe(409);
    expect(calls).toBe(1);
    expect(createHash('sha256').update(body.get('code_verifier')!).digest('base64url')).toBe(authorize.searchParams.get('code_challenge'));
    expect(body.get('redirect_uri')).toBe(authorize.searchParams.get('redirect_uri'));
    release();
    expect((await first).status).toBe(200);
    // Completion RPC arrives after the browser callback.
    expect(await service.waitForCallback('openai')).toMatchObject({
      accessToken: 'synthetic-access',
      refreshToken: 'synthetic-refresh',
    });
    await expect(service.waitForCallback('openai')).rejects.toThrow('No pending');
  } finally {
    release();
    service.cancelFlow();
    config.tokenUrl = original;
    issuer.stop(true);
  }
});
it('cancels an in-flight token request and ignores its late response', async () => {
  const config = getOAuthConfig('openai')!,
    original = config.tokenUrl;
  let arrived = false,
    release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const issuer = Bun.serve({
    port: 0,
    async fetch() {
      arrived = true;
      await gate;
      return Response.json({ access_token: 'late', refresh_token: 'late' });
    },
  });
  const service = new OAuthFlowService(logger);
  try {
    config.tokenUrl = `http://127.0.0.1:${issuer.port}/token`;
    const { authUrl } = await service.initiateFlow('openai');
    const auth = new URL(authUrl!);
    const url = new URL(auth.searchParams.get('redirect_uri')!);
    url.hostname = '127.0.0.1';
    url.searchParams.set('state', auth.searchParams.get('state')!);
    url.searchParams.set('code', 'synthetic');
    const pending = service.waitForCallback('openai');
    void pending.catch(() => undefined);
    const browser = fetch(url).catch(() => null);
    for (let n = 0; n < 100 && !arrived; n++) await Bun.sleep(2);
    expect(arrived).toBe(true);
    service.cancelFlow('openai');
    await expect(pending).rejects.toThrow('cancelled');
    release();
    await browser;
    await expect(service.waitForCallback('openai')).rejects.toThrow('No pending');
  } finally {
    release();
    service.cancelFlow();
    config.tokenUrl = original;
    issuer.stop(true);
  }
});
it('redacts token errors and rejects provider mismatch without consuming the pending flow', async () => {
  const config = getOAuthConfig('openai')!,
    original = config.tokenUrl;
  const issuer = Bun.serve({
    port: 0,
    fetch() {
      return new Response('PRIVATE_PROVIDER_TOKEN', { status: 401 });
    },
  });
  const service = new OAuthFlowService(logger);
  try {
    config.tokenUrl = `http://127.0.0.1:${issuer.port}/token`;
    const { authUrl } = await service.initiateFlow('openai');
    await expect(service.waitForCallback('github-copilot')).rejects.toThrow('mismatch');
    const auth = new URL(authUrl!),
      url = new URL(auth.searchParams.get('redirect_uri')!);
    url.hostname = '127.0.0.1';
    url.searchParams.set('state', auth.searchParams.get('state')!);
    url.searchParams.set('code', 'synthetic');
    expect((await fetch(url)).status).toBe(400);
    await expect(service.waitForCallback('openai')).rejects.toThrow('OAuth token exchange failed');
  } finally {
    service.cancelFlow();
    config.tokenUrl = original;
    issuer.stop(true);
  }
});

it('expires completed authorization when the renderer never completes it', async () => {
  const originalTimer = globalThis.setTimeout,
    callbacks: Array<() => void> = [];
  globalThis.setTimeout = ((callback: any, delay?: number, ...args: any[]) => {
    if (delay === 300000) callbacks.push(() => callback(...args));
    return originalTimer(callback, delay, ...args);
  }) as typeof setTimeout;
  const config = getOAuthConfig('openai')!,
    original = config.tokenUrl;
  const issuer = Bun.serve({
      port: 0,
      fetch() {
        return Response.json({ access_token: 'unused-candidate', refresh_token: 'unused-refresh' });
      },
    }),
    service = new OAuthFlowService(logger);
  try {
    config.tokenUrl = `http://127.0.0.1:${issuer.port}/token`;
    const { authUrl } = await service.initiateFlow('openai');
    const auth = new URL(authUrl!),
      url = new URL(auth.searchParams.get('redirect_uri')!);
    url.hostname = '127.0.0.1';
    url.searchParams.set('state', auth.searchParams.get('state')!);
    url.searchParams.set('code', 'synthetic');
    const response = await fetch(url);
    expect(await response.text()).toContain('Return to Lilka to validate');
    expect(callbacks).toHaveLength(2);
    callbacks[1]();
    await expect(service.waitForCallback('openai')).rejects.toThrow('No pending');
  } finally {
    service.cancelFlow();
    config.tokenUrl = original;
    issuer.stop(true);
    globalThis.setTimeout = originalTimer;
  }
});
