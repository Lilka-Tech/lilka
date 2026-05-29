import { describe, expect, it } from 'bun:test';
import { DeleteProviderUseCase } from '@/server/lilka/providers/domain/use-cases/delete-provider.use-case';

describe('DeleteProviderUseCase', () => {
  it('delegates deletion to the repository', async () => {
    const captured: { id: string | null } = { id: null };
    const loggerMock = { setContext: () => {}, info: () => {} };
    const repoMock = {
      findById: async () => null,
      delete: async (id: string) => {
        captured.id = id;
      },
    };

    const useCase = new DeleteProviderUseCase(loggerMock as any, repoMock as any);
    await useCase.execute('p-1');

    expect(captured.id).toBe('p-1');
  });
});
