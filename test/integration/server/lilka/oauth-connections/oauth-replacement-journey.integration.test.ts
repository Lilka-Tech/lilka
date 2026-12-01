import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { getOAuthConfig } from '@/server/lilka/oauth-connections/domain/config/oauth-providers.config';
import { OAuthConnectionEntity } from '@/server/lilka/oauth-connections/domain/entities/oauth-connection.entity';
import { OAuthFlowService } from '@/server/lilka/oauth-connections/domain/services/oauth-flow.service';
import { OAuthModelDiscoveryService } from '@/server/lilka/oauth-connections/domain/services/oauth-model-discovery.service';
import { ConnectOAuthUseCase } from '@/server/lilka/oauth-connections/domain/use-cases/connect-oauth.use-case';
import { OAuthConnectionsRepositoryAdapter } from '@/server/lilka/oauth-connections/outbound/adapters/oauth-connections.repository.adapter';

const logger = { info() {}, warn() {} } as any;
it('runs callback→authenticated catalog→encrypted CAS replacement and preserves previous credentials on invalid candidate', async () => {
  const config = getOAuthConfig('openai')!,
    prior = { tokenUrl: config.tokenUrl, codexBaseUrl: config.codexBaseUrl };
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
  const repo = new OAuthConnectionsRepositoryAdapter(logger, db.getRepository(OAuthConnectionEntity)),
    flow = new OAuthFlowService(logger);
  const discovery = new OAuthModelDiscoveryService(logger, {} as any, {} as any),
    useCase = new ConnectOAuthUseCase(logger, flow, repo, discovery, {} as any);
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
      const auth = new URL(authUrl!),
        url = new URL(auth.searchParams.get('redirect_uri')!);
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
