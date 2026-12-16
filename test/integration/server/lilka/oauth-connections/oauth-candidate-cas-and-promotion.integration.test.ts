import { describe, expect, it, mock } from 'bun:test';
import { DataSource } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AcpProviderRepositoryAdapter } from '@/server/lilka/acps/outbound/adapters/acp-provider.repository.adapter';
import { FreeSetupOrchestrator } from '@/server/lilka/free-setup/domain/services/free-setup-orchestrator.service';
import { getOAuthConfig } from '@/server/lilka/oauth-connections/domain/config/oauth-providers.config';
import { OAuthConnectionEntity } from '@/server/lilka/oauth-connections/domain/entities/oauth-connection.entity';
import { OAuthTokenRefreshService } from '@/server/lilka/oauth-connections/domain/services/oauth-token-refresh.service';
import { OAuthConnectionsRepositoryAdapter } from '@/server/lilka/oauth-connections/outbound/adapters/oauth-connections.repository.adapter';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { UpdateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/update-provider.use-case';
import { ProvidersRepositoryAdapter } from '@/server/lilka/providers/outbound/adapters/providers.repository.adapter';

const logger = { debug() {}, info() {}, warn() {} } as any;

describe('ACP and provider candidate CAS semantics', () => {
  it('commits an ACP candidate atomically and refuses a stale configuration snapshot', async () => {
    const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [AcpProviderEntity], synchronize: true }).initialize();
    try {
      const repo = db.getRepository(AcpProviderEntity);
      const adapter = new AcpProviderRepositoryAdapter(repo, logger);
      const original = await adapter.create({ name: 'QA', command: 'qa-acp', envData: { KEY: 'initial' } });
      const replacement = await adapter.updateIfUnchanged(original.id, original, { envData: { KEY: 'replacement' } });
      expect(replacement.envData).toEqual({ KEY: 'replacement' });
      await expect(adapter.updateIfUnchanged(original.id, original, { envData: { KEY: 'stale' } })).rejects.toThrow('changed');
      expect((await adapter.findById(original.id)).envData).toEqual({ KEY: 'replacement' });
      const table = repo.metadata.tableName;
      await db.query(`CREATE TRIGGER reject_candidate BEFORE UPDATE ON "${table}" BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`);
      await expect(adapter.updateIfUnchanged(original.id, replacement, { envData: { KEY: 'failed' } })).rejects.toThrow('fixture failure');
      expect((await adapter.findById(original.id)).envData).toEqual({ KEY: 'replacement' });
    } finally {
      await db.destroy();
    }
  });

  it('commits against the validated provider configuration and preserves a newer editor', async () => {
    const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [ProviderEntity], synchronize: true }).initialize();
    try {
      const repository = new ProvidersRepositoryAdapter(logger, db.getRepository(ProviderEntity));
      const original = await repository.create({ name: 'groq', baseUrl: 'https://original.example/v1', apiKey: 'original' });
      await repository.update(original.id, { baseUrl: 'https://new-editor.example/v1', apiKey: 'new-editor' });
      const seedModels = mock();
      const update = new UpdateProviderUseCase(logger, repository, { seedModels } as any, { execute: (id: string) => repository.findById(id) } as any);
      await expect(update.execute({ id: original.id, apiKey: 'stale-candidate' }, original)).rejects.toThrow('changed');
      expect((await repository.findById(original.id))?.apiKey).toBe('new-editor');
      expect(seedModels).not.toHaveBeenCalled();
    } finally {
      await db.destroy();
    }
  });

  it('rolls back an otherwise validated credential if model synchronization fails, including a missing previous key', async () => {
    for (const previous of ['previous-key', undefined]) {
      const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [ProviderEntity], synchronize: true }).initialize();
      try {
        const repository = new ProvidersRepositoryAdapter(logger, db.getRepository(ProviderEntity));
        const original = await repository.create({ name: 'groq', baseUrl: 'https://qa.example/v1', apiKey: previous });
        const update = new UpdateProviderUseCase(
          logger,
          repository,
          {
            seedModels: async () => {
              throw new Error('synthetic sync failure');
            },
          } as any,
          { execute: (id: string) => repository.findById(id) } as any,
        );
        const orchestrator = new FreeSetupOrchestrator(
          logger,
          repository,
          update,
          {} as any,
          {} as any,
          {} as any,
          {} as any,
          {} as any,
          {} as any,
          { testProviderConnection: async () => ({ ok: true, modelCount: 1 }) } as any,
        );
        await expect(orchestrator.applyApiKey('groq', 'candidate-key')).rejects.toThrow('preservada');
        expect((await repository.findById(original.id))?.apiKey ?? undefined).toBe(previous);
      } finally {
        await db.destroy();
      }
    }
  });
});

describe('OAuth candidate promotion and refresh serialization', () => {
  it('promotes atomically while preserving identity and rejecting stale or failed replacement', async () => {
    const source = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [OAuthConnectionEntity],
      synchronize: true,
    }).initialize();
    try {
      const repository = source.getRepository(OAuthConnectionEntity);
      const adapter = new OAuthConnectionsRepositoryAdapter(logger, repository);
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
      await source.query(
        `CREATE TRIGGER reject_candidate BEFORE UPDATE ON "${repository.metadata.tableName}" BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`,
      );
      await expect(
        adapter.promote({ providerName: 'qa-account', userName: 'failed' }, { id: replacement.id, updatedAt: replacement.updatedAt }),
      ).rejects.toThrow('fixture failure');
      expect((await adapter.findByProvider('qa-account'))?.userName).toBe('new');
      expect(await repository.count()).toBe(1);
    } finally {
      await source.destroy();
    }
  });

  it('serializes refresh rotation and rejects stale refresh success/rejection after account replacement', async () => {
    const config = getOAuthConfig('openai')!;
    const original = config.tokenUrl;
    let release!: () => void;
    let calls = 0;
    let status = 200;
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
    const repo = new OAuthConnectionsRepositoryAdapter(logger, source.getRepository(OAuthConnectionEntity));
    const service = new OAuthTokenRefreshService(logger, repo);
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
      const a = service.getValidToken(connection);
      const b = service.getValidToken(connection);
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
      const repo = new OAuthConnectionsRepositoryAdapter(logger, source.getRepository(OAuthConnectionEntity));
      const a = await repo.create({ providerName: 'qa-provider-a', credentialSource: 'official_local_runtime' });
      const b = await repo.create({ providerName: 'qa-provider-b', credentialSource: 'official_local_runtime' });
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
});
