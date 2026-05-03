import { describe, expect, it } from 'bun:test';
import { UpdateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/update-agency.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('UpdateAgencyUseCase', () => {
  it('updates agency, strips id/undefined and returns reloaded entity', async () => {
    let updatedId: string | undefined;
    let updatedData: any;

    const repo = {
      update: async (id: string, data: any) => {
        updatedId = id;
        updatedData = data;
      },
    } as any;

    const queryById = {
      execute: async (id: string) => [{ id, name: 'Updated' }, null],
    } as any;

    const useCase = new UpdateAgencyUseCase(createPinoLoggerMock() as any, repo, queryById);

    const [result, err] = await useCase.execute({
      id: 'a1',
      name: 'Updated',
      description: undefined,
    });

    expect(err).toBeNull();
    expect(updatedId).toBe('a1');
    expect(updatedData).toEqual({ name: 'Updated' });
    expect(result?.id).toBe('a1');
  });

  it('returns null when reload not found', async () => {
    const repo = { update: async () => {} } as any;
    const queryById = { execute: async () => [null, null] } as any;

    const useCase = new UpdateAgencyUseCase(createPinoLoggerMock() as any, repo, queryById);
    const [result, err] = await useCase.execute({ id: 'missing', name: 'X' });

    expect(err).toBeNull();
    expect(result).toBeNull();
  });
});
