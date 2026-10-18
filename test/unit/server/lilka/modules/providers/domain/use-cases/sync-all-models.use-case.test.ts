import { describe, expect, it } from 'bun:test';
import { SyncAllModelsUseCase } from '@/server/lilka/providers/domain/use-cases/sync-all-models.use-case';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { AuthFieldTarget } from '@/server/shared/enums/auth/auth-field-target.enum';

describe('SyncAllModelsUseCase', () => {
  const loggerMock = { setContext: () => {}, info: () => {}, debug: () => {} };

  it('skips remote providers without an apiKey and sums successes', async () => {
    const providers = [
      { id: 'p-1', name: ProviderName.OPENAI, baseUrl: 'https://a', apiKey: 'k1', authFields: [{ target: AuthFieldTarget.HEADER, name: 'x-key', value: 'v' }] },
      { id: 'p-2', name: ProviderName.ANTHROPIC, baseUrl: 'https://b' }, // no key -> skipped
      { id: 'p-3', name: ProviderName.OLLAMA, baseUrl: 'http://local' }, // local -> included
    ];
    const seeded: Array<{ id: string; authFields?: unknown[] }> = [];

    const modelSyncMock = {
      seedModels: async (id: string, config: { authFields?: unknown[] }) => {
        seeded.push({ id, authFields: config.authFields });
      },
    };
    const queryAllMock = { execute: async () => providers };

    const useCase = new SyncAllModelsUseCase(loggerMock as any, modelSyncMock as any, queryAllMock as any);

    const result = await useCase.execute();

    expect(seeded).toEqual([
      { id: 'p-1', authFields: providers[0].authFields },
      { id: 'p-3', authFields: undefined },
    ]);
    expect(result.synced).toBe(2);
    expect(result.failed).toEqual([]);
  });

  it('captures seed failures without aborting', async () => {
    const providers = [
      { id: 'p-1', name: ProviderName.OPENAI, baseUrl: 'https://a', apiKey: 'k' },
      { id: 'p-2', name: ProviderName.GROQ, baseUrl: 'https://b', apiKey: 'k' },
    ];
    const modelSyncMock = {
      seedModels: async (id: string) => {
        if (id === 'p-1') throw new Error('boom');
      },
    };
    const queryAllMock = { execute: async () => providers };

    const useCase = new SyncAllModelsUseCase(loggerMock as any, modelSyncMock as any, queryAllMock as any);

    const result = await useCase.execute();
    expect(result.synced).toBe(1);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0].error).toBe('boom');
  });
});

it('reports a Result error from the real model sync adapter without falsely counting it as synced', async () => {
  const { ModelSyncAdapter } = await import('@/server/lilka/providers/outbound/adapters/model-sync.adapter');
  const logger = { info() {}, debug() {} } as any;
  const adapter = new ModelSyncAdapter(
    logger,
    { seedModels: async (id: string) => (id === 'failed' ? [null, new Error('model inventory write failed')] : [undefined, null]) } as any,
    {} as any,
  );
  const useCase = new SyncAllModelsUseCase(logger, adapter, {
    execute: async () => [
      { id: 'failed', name: ProviderName.OLLAMA, baseUrl: 'http://example.invalid' },
      { id: 'ok', name: ProviderName.LMSTUDIO, baseUrl: 'http://example.invalid' },
    ],
  } as any);
  expect(await useCase.execute()).toEqual({ synced: 1, failed: [{ provider: ProviderName.OLLAMA, error: 'model inventory write failed' }] });
});

it('reports named-key selection instead of silently syncing with a different identity', async () => {
  let writes = 0;
  const useCase = new SyncAllModelsUseCase(
    { info() {} } as any,
    {
      seedModels: async () => {
        writes++;
      },
    } as any,
    {
      execute: async () => [{ id: 'named-only', name: 'openai', credentials: [{ id: 'work', name: 'Work', apiKey: 'secret' }] }],
    } as any,
  );
  const result = await useCase.execute();
  expect(result.synced).toBe(0);
  expect(result.failed[0]?.error).toContain('Selecione uma chave');
  expect(writes).toBe(0);
});
