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

  it('does not unlink or delete when an active task still references the agency and includes a descriptive message', async () => {
    let deletes = 0;
    let unlinks = 0;
    const useCase = new DeleteAgencyUseCase(
      createPinoLoggerMock() as any,
      agencyRepo({ delete: async () => deletes++ }),
      { find: async () => [] } as any,
      { find: async () => [{ id: 'task-1', projectId: 'project-1', status: 'running' }] } as any,
      { find: async () => [] } as any,
      { unlinkAgencyFromAllProjects: async () => unlinks++ } as any,
    );

    let caught: any;
    try {
      await useCase.execute(agencyId);
    } catch (error) {
      caught = error;
    }

    expect(caught.getResponse()).toMatchObject({ code: 'RESOURCE_IN_USE', resourceType: 'agency', resourceId: agencyId });
    expect(caught.getResponse().message).toContain('task-1');
    expect(caught.getResponse().message).toContain('running');
    expect(deletes).toBe(0);
    expect(unlinks).toBe(0);
  });

  it('allows deleting an agency when only terminal historical tasks exist and detaches their agencyId and stepId', async () => {
    let deletedId: UUID | undefined;
    const taskUpdates: unknown[] = [];
    const useCase = new DeleteAgencyUseCase(
      createPinoLoggerMock() as any,
      agencyRepo({
        delete: async (id: UUID) => {
          deletedId = id;
          return { id };
        },
      }),
      { find: async () => [] } as any,
      {
        find: async () => [
          { id: 'task-done', projectId: 'project-1', status: 'completed' },
          { id: 'task-fail', projectId: 'project-1', status: 'failed' },
          { id: 'task-cancel', projectId: 'project-1', status: 'cancelled' },
        ],
        update: async (criteria: unknown, patch: unknown) => taskUpdates.push({ criteria, patch }),
      } as any,
      { find: async () => [] } as any,
    );

    await useCase.execute(agencyId);

    expect(deletedId).toBe(agencyId);
    expect(taskUpdates).toHaveLength(1);
    expect((taskUpdates[0] as any).patch).toEqual({ agencyId: null, stepId: null });
  });

  it('allows deleting an agency when only inactive triggers reference it and detaches them', async () => {
    let deletedId: UUID | undefined;
    const triggerUpdates: unknown[] = [];
    const useCase = new DeleteAgencyUseCase(
      createPinoLoggerMock() as any,
      agencyRepo({
        delete: async (id: UUID) => {
          deletedId = id;
          return { id };
        },
      }),
      { find: async () => [] } as any,
      { find: async () => [] } as any,
      {
        find: async () => [{ id: 'trigger-off', name: 'paused', projectId: 'project-1', agencyId, sourceAgencyId: null, isActive: false }],
        update: async (id: string, patch: unknown) => triggerUpdates.push({ id, patch }),
      } as any,
    );

    await useCase.execute(agencyId);

    expect(deletedId).toBe(agencyId);
    expect(triggerUpdates).toEqual([{ id: 'trigger-off', patch: { agencyId: null } }]);
  });

  it('blocks deletion when an active trigger targets or sources the agency', async () => {
    let deletes = 0;
    const useCase = new DeleteAgencyUseCase(
      createPinoLoggerMock() as any,
      agencyRepo({ delete: async () => deletes++ }),
      { find: async () => [] } as any,
      { find: async () => [] } as any,
      { find: async () => [{ id: 'trigger-1', name: 'after task', projectId: 'project-1', agencyId: null, sourceAgencyId: agencyId, isActive: true }] } as any,
    );

    let caught: any;
    try {
      await useCase.execute(agencyId);
    } catch (error) {
      caught = error;
    }

    expect(caught.getResponse()).toMatchObject({ code: 'RESOURCE_IN_USE' });
    expect(caught.getResponse().message).toContain('after task');
    expect(caught.getResponse().message).toContain('trigger-1');
    expect(deletes).toBe(0);
  });
});
