import { describe, expect, it } from 'bun:test';
import { UpdateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/update-provider.use-case';
import { ProviderName } from '@/server/shared/domain/enums/provider-name.enum';

describe('UpdateProviderUseCase', () => {
  const loggerMock = { setContext: () => {}, info: () => {} };

  it('returns null when the provider does not exist', async () => {
    const queryByIdMock = { execute: async () => null };
    const repoMock = { update: async () => {} };
    const modelSyncMock = { seedModels: async () => {} };

    const useCase = new UpdateProviderUseCase(
      loggerMock as any,
      repoMock as any,
      modelSyncMock as any,
      queryByIdMock as any,
    );

    const result = await useCase.execute({ id: 'missing', name: ProviderName.OPENAI });
    expect(result).toBeNull();
  });

  it('re-seeds models when apiKey changes on a remote provider', async () => {
    const existing = {
      id: 'p-1',
      name: ProviderName.OPENAI,
      baseUrl: 'https://a',
      apiKey: 'old',
    };
    const updated = { ...existing, apiKey: 'new' };
    let seedArgs: any = null;
    let updateArgs: any = null;

    let lookupCall = 0;
    const queryByIdMock = {
      execute: async () => {
        lookupCall += 1;
        return lookupCall === 1 ? existing : updated;
      },
    };
    const repoMock = {
      update: async (id: string, payload: any) => {
        updateArgs = { id, payload };
      },
    };
    const modelSyncMock = {
      seedModels: async (id: string, config: any, apiKey?: string) => {
        seedArgs = { id, config, apiKey };
      },
    };

    const useCase = new UpdateProviderUseCase(
      loggerMock as any,
      repoMock as any,
      modelSyncMock as any,
      queryByIdMock as any,
    );

    const result = await useCase.execute({ id: 'p-1', apiKey: 'new' });

    expect(result).toEqual(updated as any);
    expect(updateArgs.id).toBe('p-1');
    expect(updateArgs.payload.apiKey).toBe('new');
    expect(seedArgs).not.toBeNull();
    expect(seedArgs.id).toBe('p-1');
    expect(seedArgs.apiKey).toBe('new');
  });

  it('does not re-seed models when nothing relevant changed', async () => {
    const existing = {
      id: 'p-1',
      name: ProviderName.OPENAI,
      baseUrl: 'https://a',
      apiKey: 'k',
    };
    let seedCalled = false;

    const queryByIdMock = { execute: async () => existing };
    const repoMock = { update: async () => {} };
    const modelSyncMock = {
      seedModels: async () => {
        seedCalled = true;
      },
    };

    const useCase = new UpdateProviderUseCase(
      loggerMock as any,
      repoMock as any,
      modelSyncMock as any,
      queryByIdMock as any,
    );

    await useCase.execute({ id: 'p-1', baseUrl: 'https://a' });
    expect(seedCalled).toBe(false);
  });
});
