import { describe, expect, it } from 'bun:test';
import { DeleteAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/delete-agency.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('DeleteAgencyUseCase', () => {
  it('deletes the agency', async () => {
    let deletedId: string | undefined;

    const repo = {
      delete: async (id: string) => {
        deletedId = id;
      },
    } as any;

    const useCase = new DeleteAgencyUseCase(createPinoLoggerMock() as any, repo);
    await useCase.execute('a1');

    expect(deletedId).toBe('a1');
  });
});
