import { describe, expect, it, mock } from 'bun:test';
import { TestProviderUseCase } from '@/server/lilka/providers/domain/use-cases/test-provider.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TestProviderUseCase', () => {
  it('returns error when provider is missing', async () => {
    const useCase = new TestProviderUseCase(createPinoLoggerMock() as any, { findById: async () => null } as any, {} as any);

    const result = await useCase.execute('missing-id');
    expect(result).toEqual({ ok: false, error: 'Provider não encontrado.' });
  });

  it('delegates connection test to ModelsSeed', async () => {
    const testProviderConnection = mock(async () => ({ ok: true, modelCount: 3 }));
    const useCase = new TestProviderUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({
          id: 'provider-id',
          name: 'openai',
          baseUrl: 'https://api.openai.com/v1',
          apiKey: 'sk-test',
          authFields: [],
        }),
      } as any,
      { testProviderConnection } as any,
    );

    const result = await useCase.execute('provider-id');
    expect(testProviderConnection).toHaveBeenCalledWith(
      {
        name: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        authFields: [],
      },
      'sk-test',
    );
    expect(result).toEqual({ ok: true, modelCount: 3 });
  });
});
