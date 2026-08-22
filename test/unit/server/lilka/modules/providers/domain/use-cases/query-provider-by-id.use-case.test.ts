import { describe, expect, it } from 'bun:test';
import { QueryProviderByIdUseCase } from '@/server/lilka/providers/domain/use-cases/query-provider-by-id.use-case';

describe('QueryProviderByIdUseCase', () => {
  it('delegates lookup to the repository', async () => {
    const captured: { id: string | null } = { id: null };
    const loggerMock = { setContext: () => {}, info: () => {}, debug: () => {} };
    const repoMock = {
      findById: async (id: string) => {
        captured.id = id;
        return { id };
      },
    };

    const useCase = new QueryProviderByIdUseCase(loggerMock as any, repoMock as any);
    const result = await useCase.execute('p-42');

    expect(captured.id).toBe('p-42');
    expect(result).toEqual({ id: 'p-42' } as any);
  });

  it('returns null when the provider is missing', async () => {
    const loggerMock = { setContext: () => {}, info: () => {}, debug: () => {} };
    const repoMock = { findById: async () => null };

    const useCase = new QueryProviderByIdUseCase(loggerMock as any, repoMock as any);
    expect(await useCase.execute('missing')).toBeNull();
  });
});
