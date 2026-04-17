import { describe, expect, it } from 'bun:test';
import { QueryProvidersUseCase } from '@/server/lilka/providers/domain/use-cases/query-providers.use-case';

describe('QueryProvidersUseCase', () => {
  it('returns all providers from the repository', async () => {
    const providers = [{ id: 'p-1' }, { id: 'p-2' }];
    const loggerMock = { setContext: () => {}, info: () => {}, debug: () => {} };
    const repoMock = { findAll: async () => providers };

    const useCase = new QueryProvidersUseCase(loggerMock as any, repoMock as any);
    const result = await useCase.execute();

    expect(result).toEqual(providers as any);
  });
});
