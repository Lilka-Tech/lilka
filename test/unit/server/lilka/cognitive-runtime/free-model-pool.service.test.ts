import { describe, expect, it } from 'bun:test';
import { FreeModelPoolService } from '@/server/lilka/cognitive-runtime/application/services/free-model-pool.service';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { OAuthConnectionsRepository } from '@/server/lilka/oauth-connections/domain/repositories/oauth-connections.repository';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

const logger = { debug() {}, info() {}, warn() {}, error() {} } as any;

function makeService(opts: {
  models?: Partial<ModelEntity>[];
  acps?: Array<{ id: string; registryId?: string; lastTestStatus?: 'ok' | 'error' | null }>;
  connections?: Array<{ providerName: string; status: string }>;
}) {
  const models = { find: async () => (opts.models ?? []) as ModelEntity[] } as any;
  const acps = { find: async () => (opts.acps ?? []) as any } as any;
  const oauthConnections = { findAll: async () => (opts.connections ?? []) as any } as unknown as OAuthConnectionsRepository;
  return new FreeModelPoolService(logger, models, acps, oauthConnections);
}

describe('FreeModelPoolService', () => {
  it('returns an empty pool when nothing is configured', async () => {
    const service = makeService({});
    expect(await service.resolvePool()).toEqual([]);
  });

  it('includes free-tier API models only when the provider has a key', async () => {
    const withKey = makeService({
      models: [{ id: 'm1', name: 'g', provider: { id: 'p1', name: ProviderName.GROQ, apiKey: 'sk-x' } as any }],
    });
    expect((await withKey.resolvePool()).map((e) => e.ref)).toEqual([{ kind: 'model', id: 'm1' }]);

    const withoutKey = makeService({
      models: [{ id: 'm1', name: 'g', provider: { id: 'p1', name: ProviderName.GROQ } as any }],
    });
    expect(await withoutKey.resolvePool()).toEqual([]);
  });

  it('treats unauthenticated free providers (openrouter) as usable without a key', async () => {
    const service = makeService({
      models: [{ id: 'm1', name: 'x:free', provider: { id: 'p', name: ProviderName.OPENROUTER } as any }],
    });
    expect((await service.resolvePool()).map((e) => e.ref.id)).toEqual(['m1']);
  });

  it('includes OAuth account models only when the account is connected', async () => {
    const connected = makeService({
      models: [{ id: 'm1', name: 'gpt', provider: { id: 'p', name: 'openai-account' } as any }],
      connections: [{ providerName: 'openai-account', status: 'connected' }],
    });
    expect((await connected.resolvePool()).map((e) => e.ref.id)).toEqual(['m1']);

    const disconnected = makeService({
      models: [{ id: 'm1', name: 'gpt', provider: { id: 'p', name: 'openai-account' } as any }],
      connections: [{ providerName: 'openai-account', status: 'requires_reauth' }],
    });
    expect(await disconnected.resolvePool()).toEqual([]);
  });

  it('excludes copilot models from the language-model pool (external-loop only)', async () => {
    const service = makeService({
      models: [{ id: 'm1', name: 'gpt-4o', provider: { id: 'p', name: 'github-copilot-account' } as any }],
      connections: [{ providerName: 'github-copilot-account', status: 'connected' }],
    });
    expect(await service.resolvePool()).toEqual([]);
  });

  it('excludes non-free models', async () => {
    const service = makeService({
      models: [{ id: 'm1', name: 'gpt', provider: { id: 'p', name: ProviderName.OPENAI, apiKey: 'k' } as any, pricePerMTokensIn: 3, pricePerMTokensOut: 6 }],
    });
    expect(await service.resolvePool()).toEqual([]);
  });

  it('includes healthy free ACP agents and orders them after model engines', async () => {
    const service = makeService({
      models: [{ id: 'm1', name: 'x:free', provider: { id: 'p', name: ProviderName.OPENROUTER } as any }],
      acps: [
        { id: 'a1', registryId: 'kilo-code', lastTestStatus: 'ok' },
        { id: 'a2', registryId: 'grok', lastTestStatus: 'error' },
        { id: 'a3', registryId: 'not-free', lastTestStatus: 'ok' },
      ],
    });
    const pool = await service.resolvePool();
    expect(pool.map((e) => e.ref)).toEqual([
      { kind: 'model', id: 'm1' },
      { kind: 'acp', id: 'a1' },
    ]);
  });

  it('resolveLanguageModelEngines omits ACP engines', async () => {
    const service = makeService({
      models: [{ id: 'm1', name: 'x:free', provider: { id: 'p', name: ProviderName.OPENROUTER } as any }],
      acps: [{ id: 'a1', registryId: 'kilo-code', lastTestStatus: 'ok' }],
    });
    expect(await service.resolveLanguageModelEngines()).toEqual([{ kind: 'model', id: 'm1' }]);
  });
});
