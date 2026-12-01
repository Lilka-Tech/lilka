import { describe, expect, it } from 'bun:test';
import { QueryModelsByProviderUseCase } from '@/server/lilka/models/domain/use-cases/query-models-by-provider.use-case';

const loggerMock = {
  info: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
};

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

it('preserves generic local and custom provider models without mutating repository results', async () => {
  const models = [
    { id: 'local', provider: { name: 'lmstudio' } },
    { id: 'custom', provider: { name: 'Custom local gateway' } },
  ];
  const useCase = new QueryModelsByProviderUseCase(loggerMock as any, { findByProvider: async () => models } as any);
  expect((await useCase.execute('')).map((model) => model.id)).toEqual(['local', 'custom']);
  expect(models).toHaveLength(2);
});
