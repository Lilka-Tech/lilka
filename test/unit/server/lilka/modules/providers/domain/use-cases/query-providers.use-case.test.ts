import { describe, expect, it } from 'bun:test';
import { QueryProvidersUseCase } from '@/server/lilka/providers/domain/use-cases/query-providers.use-case';

describe('QueryProvidersUseCase', () => {
  it('returns all providers from the repository', async () => {
    const providers = [
      { id: 'p-2', name: 'Beta' },
      { id: 'p-1', name: 'Alpha' },
    ];
    const loggerMock = {
      setContext: () => {},
      info: () => {},
      debug: () => {},
    };
    const repoMock = { findAll: async () => providers };

    const useCase = new QueryProvidersUseCase(loggerMock as any, repoMock as any);
    const result = await useCase.execute();

    expect(result).toEqual([
      { id: 'p-1', name: 'Alpha' },
      { id: 'p-2', name: 'Beta' },
    ] as any);
  });
});

it('preserves generic local and custom providers without mutating repository results', async () => {
  const providers = [
    { id: 'local', name: 'lmstudio' },
    { id: 'custom', name: 'Custom local gateway' },
    { id: 'openai', name: 'openai' },
  ];
  const useCase = new QueryProvidersUseCase({ debug() {} } as any, { findAll: async () => providers } as any);
  expect((await useCase.execute()).map((provider) => provider.id)).toEqual(['custom', 'local', 'openai']);
  expect(providers).toHaveLength(3);
});

it('excludes custom model storage and the legacy Free facade from provider settings', async () => {
  const providers = [
    { id: 'custom', name: 'custom-models' },
    { id: 'free', name: 'lilka-free' },
    { id: 'api', name: 'openai' },
  ];
  const useCase = new QueryProvidersUseCase({ debug() {} } as any, { findAll: async () => providers } as any);
  expect((await useCase.execute()).map((provider) => provider.id)).toEqual(['api']);
});
