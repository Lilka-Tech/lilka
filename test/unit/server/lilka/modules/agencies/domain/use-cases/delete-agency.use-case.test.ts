import { describe, expect, it } from 'bun:test';
import { DeleteAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/delete-agency.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const agencyId = '00000000-0000-0000-0000-000000000102' as UUID;

describe('DeleteAgencyUseCase', () => {
  it('deletes the agency', async () => {
    let deletedId: UUID | undefined;

    const repo = {
      delete: async (id: UUID) => {
        deletedId = id;
      },
    } as any;

    const useCase = new DeleteAgencyUseCase(createPinoLoggerMock() as any, repo);
    await useCase.execute(agencyId);

    expect(deletedId).toBe(agencyId);
  });
});
