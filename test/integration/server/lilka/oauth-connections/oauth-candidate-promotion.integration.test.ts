import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { OAuthConnectionEntity } from '@/server/lilka/oauth-connections/domain/entities/oauth-connection.entity';
import { OAuthConnectionsRepositoryAdapter } from '@/server/lilka/oauth-connections/outbound/adapters/oauth-connections.repository.adapter';

it('promotes atomically while preserving identity and rejecting stale or failed replacement', async () => {
  const source = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [OAuthConnectionEntity],
    synchronize: true,
  }).initialize();
  try {
    const repository = source.getRepository(OAuthConnectionEntity);
    const adapter = new OAuthConnectionsRepositoryAdapter({ info() {} } as any, repository);
    const previous = await adapter.create({
      providerName: 'qa-account',
      credentialSource: 'official_local_runtime',
      userName: 'old',
    });
    const replacement = await adapter.promote(
      {
        providerName: 'qa-account',
        credentialSource: 'official_local_runtime',
        userName: 'new',
      },
      { id: previous.id, updatedAt: previous.updatedAt },
    );
    expect(replacement.id).toBe(previous.id);
    expect(replacement.userName).toBe('new');
    expect(await repository.count()).toBe(1);
    await expect(adapter.promote({ providerName: 'qa-account', userName: 'stale' }, { id: 'stale-id', updatedAt: previous.updatedAt })).rejects.toThrow(
      'changed',
    );
    expect((await adapter.findByProvider('qa-account'))?.userName).toBe('new');
    await source.query(`CREATE TRIGGER reject_candidate BEFORE UPDATE ON "${repository.metadata.tableName}" BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`);
    await expect(adapter.promote({ providerName: 'qa-account', userName: 'failed' }, { id: replacement.id, updatedAt: replacement.updatedAt })).rejects.toThrow(
      'fixture failure',
    );
    expect((await adapter.findByProvider('qa-account'))?.userName).toBe('new');
    expect(await repository.count()).toBe(1);
  } finally {
    await source.destroy();
  }
});

it('serializes refresh rotation and rejects stale refresh success/rejection after account replacement', async () => {
  const { OAuthTokenRefreshService } = await import('@/server/lilka/oauth-connections/domain/services/oauth-token-refresh.service');
  const { getOAuthConfig } = await import('@/server/lilka/oauth-connections/domain/config/oauth-providers.config');
  const config = getOAuthConfig('openai')!,
    original = config.tokenUrl;
  let release!: () => void,
    calls = 0,
    status = 200;
  let gate = Promise.resolve();
  const issuer = Bun.serve({
    port: 0,
    async fetch(request) {
      calls++;
      const body = new URLSearchParams(await request.text());
      expect(body.get('grant_type')).toBe('refresh_token');
      await gate;
      return Response.json(
        status === 200
          ? {
              access_token: 'rotated-access',
              refresh_token: 'rotated-refresh',
              expires_in: 3600,
            }
          : {
              error: status === 400 ? 'invalid_grant' : 'temporarily_unavailable',
            },
        { status },
      );
    },
  });
  const source = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [OAuthConnectionEntity],
    synchronize: true,
  }).initialize();
  const repo = new OAuthConnectionsRepositoryAdapter({ info() {} } as any, source.getRepository(OAuthConnectionEntity));
  const service = new OAuthTokenRefreshService({ info() {} } as any, repo);
  try {
    config.tokenUrl = `http://127.0.0.1:${issuer.port}/token`;
    let connection = await repo.create({
      providerName: 'openai-account',
      accessToken: 'old-access',
      refreshToken: 'old-refresh',
      tokenExpiresAt: new Date(0),
    });
    gate = new Promise((resolve) => {
      release = resolve;
    });
    const a = service.getValidToken(connection),
      b = service.getValidToken(connection);
    void a.catch(() => {});
    void b.catch(() => {});
    for (let i = 0; i < 100 && !calls; i++) await Bun.sleep(2);
    expect(calls).toBe(1);
    release();
    expect(await a).toBe('rotated-access');
    expect(await b).toBe('rotated-access');
    connection = (await repo.findByProvider('openai-account'))!;
    expect(connection.refreshToken).toBe('rotated-refresh');
    await source.getRepository(OAuthConnectionEntity).update(connection.id, { tokenExpiresAt: new Date(0) });
    connection = (await repo.findByProvider('openai-account'))!;
    gate = new Promise((resolve) => {
      release = resolve;
    });
    const stale = service.getValidToken(connection);
    void stale.catch(() => {});
    for (let i = 0; i < 100 && calls < 2; i++) await Bun.sleep(2);
    const replacement = await repo.promote(
      {
        providerName: 'openai-account',
        accessToken: 'replacement',
        refreshToken: 'replacement-refresh',
        tokenExpiresAt: new Date(0),
      },
      { id: connection.id, updatedAt: connection.updatedAt },
    );
    release();
    await expect(stale).rejects.toThrow('changed');
    expect((await repo.findById(connection.id))?.accessToken).toBe('replacement');
    status = 503;
    gate = Promise.resolve();
    await expect(service.getValidToken(replacement)).rejects.toThrow('refresh failed');
    expect((await repo.findById(connection.id))?.status).toBe('connected');
    status = 400;
    await expect(service.getValidToken(replacement)).rejects.toThrow('refresh failed');
    expect((await repo.findById(connection.id))?.status).toBe('requires_reauth');
    expect(await repo.updateStatusIfUnchanged(replacement.id, replacement.updatedAt, 'runtime_error')).toBe(false);
  } finally {
    release?.();
    issuer.stop(true);
    config.tokenUrl = original;
    await source.destroy();
  }
});

it('coordinates promotions for two providers sharing one SQLite connection', async () => {
  const source = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [OAuthConnectionEntity], synchronize: true }).initialize();
  try {
    const repo = new OAuthConnectionsRepositoryAdapter({ info() {} } as any, source.getRepository(OAuthConnectionEntity));
    const a = await repo.create({ providerName: 'qa-provider-a', credentialSource: 'official_local_runtime' }),
      b = await repo.create({ providerName: 'qa-provider-b', credentialSource: 'official_local_runtime' });
    const replacements = await Promise.all([
      repo.promote({ providerName: a.providerName, userName: 'new-a' }, { id: a.id, updatedAt: a.updatedAt }),
      repo.promote({ providerName: b.providerName, userName: 'new-b' }, { id: b.id, updatedAt: b.updatedAt }),
    ]);
    expect(replacements.map((row) => row.userName)).toEqual(['new-a', 'new-b']);
    expect(await source.getRepository(OAuthConnectionEntity).count()).toBe(2);
  } finally {
    await source.destroy();
  }
});
