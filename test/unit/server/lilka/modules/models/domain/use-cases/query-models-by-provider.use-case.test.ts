import { describe, expect, it } from 'bun:test';
import { QueryModelsByProviderUseCase } from '@/server/lilka/models/domain/use-cases/query-models-by-provider.use-case';

const loggerMock = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

describe('QueryModelsByProviderUseCase', () => {
  it('delegates to repository findByProvider', async () => {
    let capturedProviderId = '';

    const useCase = new QueryModelsByProviderUseCase(
      loggerMock as any,
      {
        findByProvider: async (providerId: string) => {
          capturedProviderId = providerId;
          return [];
        },
      } as any,
    );

    await useCase.execute('provider-1');
    expect(capturedProviderId).toBe('provider-1');
  });
});
