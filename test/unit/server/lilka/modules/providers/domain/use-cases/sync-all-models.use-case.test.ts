import { describe, expect, it } from 'bun:test';
import { SyncAllModelsUseCase } from '@/server/lilka/providers/domain/use-cases/sync-all-models.use-case';
import { ProviderName } from '@/server/shared/domain/enums/provider-name.enum';

describe('SyncAllModelsUseCase', () => {
  const loggerMock = { setContext: () => {}, info: () => {} };

  it('skips remote providers without an apiKey and sums successes', async () => {
    const providers = [
      { id: 'p-1', name: ProviderName.OPENAI, baseUrl: 'https://a', apiKey: 'k1' },
      { id: 'p-2', name: ProviderName.ANTHROPIC, baseUrl: 'https://b' }, // no key -> skipped
      { id: 'p-3', name: ProviderName.OLLAMA, baseUrl: 'http://local' }, // local -> included
    ];
    const seeded: string[] = [];

    const modelSyncMock = {
      seedModels: async (id: string) => {
        seeded.push(id);
      },
    };
    const queryAllMock = { execute: async () => providers };

    const useCase = new SyncAllModelsUseCase(
      loggerMock as any,
      modelSyncMock as any,
      queryAllMock as any,
    );

    const result = await useCase.execute();

    expect(seeded).toEqual(['p-1', 'p-3']);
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

    const useCase = new SyncAllModelsUseCase(
      loggerMock as any,
      modelSyncMock as any,
      queryAllMock as any,
    );

    const result = await useCase.execute();
    expect(result.synced).toBe(1);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0].error).toBe('boom');
  });
});
