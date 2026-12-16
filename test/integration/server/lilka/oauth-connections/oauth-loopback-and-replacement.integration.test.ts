import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { DataSource } from 'typeorm';
import { getOAuthConfig } from '@/server/lilka/oauth-connections/domain/config/oauth-providers.config';
import { OAuthConnectionEntity } from '@/server/lilka/oauth-connections/domain/entities/oauth-connection.entity';
import { OAuthFlowService } from '@/server/lilka/oauth-connections/domain/services/oauth-flow.service';
import { OAuthModelDiscoveryService } from '@/server/lilka/oauth-connections/domain/services/oauth-model-discovery.service';
import { ConnectOAuthUseCase } from '@/server/lilka/oauth-connections/domain/use-cases/connect-oauth.use-case';
import { OAuthConnectionsRepositoryAdapter } from '@/server/lilka/oauth-connections/outbound/adapters/oauth-connections.repository.adapter';

const logger = { info() {}, warn() {} } as any;

describe('OAuth loopback callback lifecycle', () => {
  it('retains early callback, enforces PKCE/state/path and consumes the code once', async () => {
    const config = getOAuthConfig('openai')!;
    const original = config.tokenUrl;
    let calls = 0;
    let body!: URLSearchParams;
    let release!: () => void;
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
      const authorize = new URL(authUrl!);
      const redirect = new URL(authorize.searchParams.get('redirect_uri')!);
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
    const config = getOAuthConfig('openai')!;
    const original = config.tokenUrl;
    let arrived = false;
    let release!: () => void;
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
    const config = getOAuthConfig('openai')!;
    const original = config.tokenUrl;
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
      const auth = new URL(authUrl!);
      const url = new URL(auth.searchParams.get('redirect_uri')!);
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
    const originalTimer = globalThis.setTimeout;
    const callbacks: Array<() => void> = [];
    globalThis.setTimeout = ((callback: any, delay?: number, ...args: any[]) => {
      if (delay === 300000) callbacks.push(() => callback(...args));
      return originalTimer(callback, delay, ...args);
    }) as typeof setTimeout;
    const config = getOAuthConfig('openai')!;
    const original = config.tokenUrl;
    const issuer = Bun.serve({
      port: 0,
      fetch() {
        return Response.json({ access_token: 'unused-candidate', refresh_token: 'unused-refresh' });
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
});

describe('OAuth replacement journey', () => {
  it('runs callback→authenticated catalog→encrypted CAS replacement and preserves previous credentials on invalid candidate', async () => {
    const config = getOAuthConfig('openai')!;
    const prior = { tokenUrl: config.tokenUrl, codexBaseUrl: config.codexBaseUrl };
    let valid = false;
    const issuer = Bun.serve({
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === '/token') {
          const form = new URLSearchParams(await req.text());
          expect(form.get('code_verifier')!.length).toBeGreaterThan(40);
          return Response.json({
            access_token: 'candidate-secret',
            refresh_token: 'candidate-refresh',
            expires_in: 3600,
          });
        }
        expect(req.headers.get('authorization')).toBe('Bearer candidate-secret');
        expect(req.headers.get('ChatGPT-Account-Id')).toBeNull();
        return Response.json({
          models: valid ? [{ slug: 'fixture-model', display_name: 'Fixture model' }] : [],
        });
      },
    });
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [OAuthConnectionEntity],
      synchronize: true,
    }).initialize();
    const repo = new OAuthConnectionsRepositoryAdapter(logger, db.getRepository(OAuthConnectionEntity));
    const flow = new OAuthFlowService(logger);
    const discovery = new OAuthModelDiscoveryService(logger, {} as any, {} as any);
    const useCase = new ConnectOAuthUseCase(logger, flow, repo, discovery, {} as any);
    try {
      config.tokenUrl = `http://127.0.0.1:${issuer.port}/token`;
      config.codexBaseUrl = `http://127.0.0.1:${issuer.port}`;
      const old = await repo.create({
        providerName: 'openai-account',
        accessToken: 'previous-secret',
        refreshToken: 'previous-refresh',
        idToken: 'old-id',
        accountId: 'previous-account',
      });
      const callback = async () => {
        const { authUrl } = await useCase.initiate('openai');
        const auth = new URL(authUrl!);
        const url = new URL(auth.searchParams.get('redirect_uri')!);
        url.hostname = '127.0.0.1';
        url.searchParams.set('state', auth.searchParams.get('state')!);
        url.searchParams.set('code', 'synthetic-code');
        expect((await fetch(url)).status).toBe(200);
      };
      await callback();
      await expect(useCase.completeFlow('openai')).rejects.toThrow('could not be validated');
      expect((await repo.findById(old.id))?.accessToken).toBe('previous-secret');
      valid = true;
      await callback();
      expect((await useCase.completeFlow('openai')).models).toEqual([
        {
          id: 'fixture-model',
          name: 'Fixture model',
          contextWindow: null,
          supportsTools: true,
          supportsStreaming: true,
        },
      ]);
      const saved = (await repo.findById(old.id))!;
      expect(saved.accessToken).toBe('candidate-secret');
      expect(saved.accountId).toBeNull();
      expect(saved.idToken).toBeUndefined();
      expect(await db.getRepository(OAuthConnectionEntity).count()).toBe(1);
      const raw = await db.getRepository(OAuthConnectionEntity).findOneByOrFail({ id: old.id });
      expect(raw.accessToken).not.toBe('candidate-secret');
      expect(raw.refreshToken).not.toBe('candidate-refresh');
      await expect(useCase.completeFlow('openai')).rejects.toThrow('No pending');
    } finally {
      flow.cancelFlow();
      Object.assign(config, prior);
      issuer.stop(true);
      await db.destroy();
    }
  });
});
