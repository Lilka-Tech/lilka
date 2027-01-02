import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { modelWithCredential } from '@/server/lilka/models/domain/services/custom-model.helpers';
import { getOAuthConfig } from '@/server/lilka/oauth-connections/domain/config/oauth-providers.config';
import { OAuthConnectionEntity } from '@/server/lilka/oauth-connections/domain/entities/oauth-connection.entity';
import { OAuthFlowService } from '@/server/lilka/oauth-connections/domain/services/oauth-flow.service';
import { OAuthModelDiscoveryService } from '@/server/lilka/oauth-connections/domain/services/oauth-model-discovery.service';
import { OAuthTokenRefreshService } from '@/server/lilka/oauth-connections/domain/services/oauth-token-refresh.service';
import { ConnectOAuthUseCase } from '@/server/lilka/oauth-connections/domain/use-cases/connect-oauth.use-case';
import { OAuthConnectionsRepositoryAdapter } from '@/server/lilka/oauth-connections/outbound/adapters/oauth-connections.repository.adapter';
import { OAuthProviderAdapter } from '@/server/lilka/oauth-connections/outbound/adapters/oauth-provider.adapter';

const logger = { debug() {}, info() {}, warn() {} } as any;

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.sig`;
}

describe('OAuth multi-account management (Phase 1)', () => {
  it('connects two distinct OpenAI subscriptions simultaneously, deduplicates same accountId, supports default switching and fallback promotion on delete', async () => {
    const config = getOAuthConfig('openai')!;
    const prior = { tokenUrl: config.tokenUrl, codexBaseUrl: config.codexBaseUrl };
    let currentAccount = { accountId: 'acct-personal', email: 'personal@example.com', token: 'tok-personal', refresh: 'ref-personal' };

    const issuer = Bun.serve({
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === '/token') {
          return Response.json({
            access_token: currentAccount.token,
            refresh_token: currentAccount.refresh,
            id_token: makeJwt({ email: currentAccount.email, name: currentAccount.email, chatgpt_account_id: currentAccount.accountId }),
            expires_in: 3600,
          });
        }
        return Response.json({
          models: [{ slug: 'gpt-5.4', display_name: 'GPT-5.4' }],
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
    const refresh = new OAuthTokenRefreshService(logger, repo);
    const discovery = new OAuthModelDiscoveryService(logger, refresh, {} as any);
    const useCase = new ConnectOAuthUseCase(logger, flow, repo, discovery, {} as any);
    const adapter = new OAuthProviderAdapter(repo, refresh);

    try {
      config.tokenUrl = `http://127.0.0.1:${issuer.port}/token`;
      config.codexBaseUrl = `http://127.0.0.1:${issuer.port}`;

      const runCallback = async (options?: { mode?: 'add' | 'replace'; label?: string }) => {
        const { authUrl } = await useCase.initiate('openai', options);
        const auth = new URL(authUrl!);
        const url = new URL(auth.searchParams.get('redirect_uri')!);
        url.hostname = '127.0.0.1';
        url.searchParams.set('state', auth.searchParams.get('state')!);
        url.searchParams.set('code', 'code-123');
        expect((await fetch(url)).status).toBe(200);
        return useCase.completeFlow('openai');
      };

      const first = await runCallback({ mode: 'add', label: 'Pessoal' });
      expect(first.connectionId).toBeTruthy();

      currentAccount = { accountId: 'acct-work', email: 'work@example.com', token: 'tok-work', refresh: 'ref-work' };
      const second = await runCallback({ mode: 'add', label: 'Trabalho' });
      expect(second.connectionId).toBeTruthy();
      expect(second.connectionId).not.toBe(first.connectionId);

      // Re-adding the same accountId updates tokens in place without creating a 3rd row.
      currentAccount = { accountId: 'acct-work', email: 'work@example.com', token: 'tok-work-v2', refresh: 'ref-work-v2' };
      const secondUpdated = await runCallback({ mode: 'add' });
      expect(secondUpdated.connectionId).toBe(second.connectionId);

      const all = await repo.findAllByProvider('openai-account');
      expect(all).toHaveLength(2);
      expect(all.find((c) => c.id === first.connectionId)?.isDefault).toBe(true);
      expect(all.find((c) => c.id === first.connectionId)?.label).toBe('Pessoal');
      expect(all.find((c) => c.id === second.connectionId)?.isDefault).toBe(false);
      expect(all.find((c) => c.id === second.connectionId)?.label).toBe('Trabalho');
      expect(all.find((c) => c.id === second.connectionId)?.accessToken).toBe('tok-work-v2');

      // Switch default to work account.
      await repo.setDefault(second.connectionId!);
      expect((await repo.findDefaultByProvider('openai-account'))?.id).toBe(second.connectionId);

      // OAuthProviderAdapter resolves explicit connectionId and rejects unknown id.
      const instA = await adapter.getModelInstance('gpt-5.4', 'openai-account', first.connectionId!);
      const instB = await adapter.getModelInstance('gpt-5.4', 'openai-account', second.connectionId!);
      const instDefault = await adapter.getModelInstance('gpt-5.4', 'openai-account');
      const instMissing = await adapter.getModelInstance('gpt-5.4', 'openai-account', '00000000-0000-4000-8000-000000000000');
      expect(instA).not.toBeNull();
      expect(instB).not.toBeNull();
      expect(instDefault).not.toBeNull();
      expect(instMissing).toBeNull();

      // modelWithCredential accepts credentialId for openai-account.
      const bound = modelWithCredential(
        { id: 'm1', name: 'gpt-5.4', interactionKind: 'generative', provider: { name: 'openai-account', baseUrl: config.codexBaseUrl } } as any,
        second.connectionId!,
      );
      expect(bound.credentialId).toBe(second.connectionId);

      // Deleting the default account automatically promotes the remaining account.
      await repo.delete(second.connectionId!);
      const remaining = await repo.findAllByProvider('openai-account');
      expect(remaining).toHaveLength(1);
      expect(remaining[0].id).toBe(first.connectionId);
      expect(remaining[0].isDefault).toBe(true);
    } finally {
      flow.cancelFlow();
      Object.assign(config, prior);
      issuer.stop(true);
      await db.destroy();
    }
  });
});
