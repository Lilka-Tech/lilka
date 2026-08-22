import { describe, expect, it } from 'bun:test';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { DeleteProviderUseCase } from '@/server/lilka/providers/domain/use-cases/delete-provider.use-case';

describe('DeleteProviderUseCase', () => {
  const loggerMock = { setContext: () => {}, info: () => {}, debug: () => {} };

  it('delegates deletion to the repository for custom providers', async () => {
    const captured: { id: string | null } = { id: null };
    const repoMock = {
      findById: async () => ({ id: 'p-1', name: 'custom-provider', baseUrl: 'https://api.example.com' }),
      delete: async (id: string) => {
        captured.id = id;
      },
    };

    const useCase = new DeleteProviderUseCase(loggerMock as any, repoMock as any);
    await useCase.execute('p-1');

    expect(captured.id).toBe('p-1');
  });

  it('throws NotFoundException when provider does not exist', async () => {
    const repoMock = {
      findById: async () => null,
      delete: async () => {},
    };

    const useCase = new DeleteProviderUseCase(loggerMock as any, repoMock as any);

    await expect(useCase.execute('missing-id')).rejects.toThrow(NotFoundException);
  });

  it('throws ForbiddenException for system providers', async () => {
    const repoMock = {
      findById: async () => ({ id: 'p-1', name: 'openai', baseUrl: 'https://api.openai.com/v1' }),
      delete: async () => {},
    };

    const useCase = new DeleteProviderUseCase(loggerMock as any, repoMock as any);

    await expect(useCase.execute('p-1')).rejects.toThrow(ForbiddenException);
  });
});
