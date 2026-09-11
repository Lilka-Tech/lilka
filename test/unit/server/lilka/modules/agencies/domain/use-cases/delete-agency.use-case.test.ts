import { describe, expect, it } from 'bun:test';
import { DeleteAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/delete-agency.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const agencyId = '00000000-0000-0000-0000-000000000102' as UUID;

function agencyRepo(overrides: Record<string, unknown> = {}) {
  return {
    findById: async () => ({ id: agencyId }),
    delete: async () => ({ id: agencyId }),
    ...overrides,
  } as any;
}

describe('DeleteAgencyUseCase', () => {
  it('deletes the agency', async () => {
    let deletedId: UUID | undefined;
    const repo = agencyRepo({
      delete: async (id: UUID) => {
        deletedId = id;
        return { id };
      },
    });
    const emptyReferences = { find: async () => [] };
    const useCase = new DeleteAgencyUseCase(createPinoLoggerMock() as any, repo, emptyReferences as any, emptyReferences as any, emptyReferences as any);
    await useCase.execute(agencyId);

    expect(deletedId).toBe(agencyId);
  });

  it('does not unlink or delete when a task still references the agency', async () => {
    let deletes = 0;
    let unlinks = 0;
    const useCase = new DeleteAgencyUseCase(
      createPinoLoggerMock() as any,
      agencyRepo({ delete: async () => deletes++ }),
      { find: async () => [] } as any,
      { find: async () => [{ id: 'task-1', projectId: 'project-1' }] } as any,
      { find: async () => [] } as any,
      { unlinkAgencyFromAllProjects: async () => unlinks++ } as any,
    );

    await expect(useCase.execute(agencyId)).rejects.toMatchObject({ response: { code: 'RESOURCE_IN_USE' } });
    expect(deletes).toBe(0);
    expect(unlinks).toBe(0);
  });

  it('blocks deletion when a trigger targets or sources the agency', async () => {
    let deletes = 0;
    const useCase = new DeleteAgencyUseCase(
      createPinoLoggerMock() as any,
      agencyRepo({ delete: async () => deletes++ }),
      { find: async () => [] } as any,
      { find: async () => [] } as any,
      { find: async () => [{ id: 'trigger-1', name: 'after task', projectId: 'project-1', agencyId: null, sourceAgencyId: agencyId }] } as any,
    );

    await expect(useCase.execute(agencyId)).rejects.toMatchObject({ response: { code: 'RESOURCE_IN_USE' } });
    expect(deletes).toBe(0);
  });
});
