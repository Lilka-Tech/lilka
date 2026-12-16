import { describe, expect, it, mock } from 'bun:test';
import { BadRequestException } from '@nestjs/common';
import { SyncProjectUseCase } from '@server/api/projects/domain/use-cases/sync-project.use-case';
import { TypeOrmProjectRepository } from '@server/api/projects/outbound/adapters/typeorm-project.repository';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';
import { createPinoLoggerMock } from '../../../utils/logger.mock';

async function withTimerGuards<T>(action: () => Promise<T>): Promise<{ result: T; scheduledTimers: string[] }> {
  const scheduledTimers: string[] = [];
  const originalSetInterval = globalThis.setInterval;
  const originalSetTimeout = globalThis.setTimeout;

  (globalThis as any).setInterval = () => {
    scheduledTimers.push('setInterval');
    return 0;
  };
  (globalThis as any).setTimeout = () => {
    scheduledTimers.push('setTimeout');
    return 0;
  };

  try {
    return { result: await action(), scheduledTimers };
  } finally {
    globalThis.setInterval = originalSetInterval;
    globalThis.setTimeout = originalSetTimeout;
  }
}

describe('SyncProjectUseCase lifecycle & schemaVersion validation', () => {
  it('does not schedule background timers from construction or explicit sync execution', async () => {
    const nextSnapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, linkedAgentRefs: ['agent:agent-1'] },
    };
    const repository = {
      findById: async () => ({ id: 'project-1', version: 1, snapshot: EMPTY_PROJECT_SNAPSHOT }),
      findMember: async () => ({ projectId: 'project-1', userId: 'user-1', role: 'non_manager' }),
      updateSnapshotIfVersionMatches: async (_id: string, expectedVersion: number, snapshot: typeof EMPTY_PROJECT_SNAPSHOT) => ({
        id: 'project-1',
        version: expectedVersion + 1,
        snapshot,
      }),
    } as any;

    const { result, scheduledTimers } = await withTimerGuards(async () => {
      const useCase = new SyncProjectUseCase(createPinoLoggerMock() as any, repository);
      return useCase.execute('user-1', { id: 'project-1', version: 1, snapshot: nextSnapshot });
    });

    expect(result).toEqual({ status: 'ok', version: 2, snapshot: nextSnapshot });
    expect(scheduledTimers).toEqual([]);
  });

  it('propagates repository failures instead of swallowing failed sync attempts', async () => {
    const failure = new Error('snapshot write failed');
    const repository = {
      findById: async () => ({ id: 'project-1', version: 1, snapshot: EMPTY_PROJECT_SNAPSHOT }),
      findMember: async () => ({ projectId: 'project-1', userId: 'user-1', role: 'non_manager' }),
      updateSnapshotIfVersionMatches: async () => {
        throw failure;
      },
    } as any;
    const useCase = new SyncProjectUseCase(createPinoLoggerMock() as any, repository);

    await expect(useCase.execute('user-1', { id: 'project-1', version: 1, snapshot: EMPTY_PROJECT_SNAPSHOT })).rejects.toThrow(failure);
  });

  it('rejects snapshots with unsupported schema versions before membership checks', async () => {
    const repository = {
      findById: async () => {
        throw new Error('should not load project');
      },
      findMember: async () => {
        throw new Error('should not check membership');
      },
      updateSnapshotIfVersionMatches: async () => {
        throw new Error('should not update snapshot');
      },
    } as any;
    const useCase = new SyncProjectUseCase(createPinoLoggerMock() as any, repository);

    await expect(
      useCase.execute('user-1', {
        id: 'project-1',
        version: 1,
        snapshot: { ...EMPTY_PROJECT_SNAPSHOT, schemaVersion: 99 } as any,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects the removed V1 package format', async () => {
    const repository = {
      findById: async () => {
        throw new Error('should not load project');
      },
    } as any;
    const useCase = new SyncProjectUseCase(createPinoLoggerMock() as any, repository);

    await expect(
      useCase.execute('user-1', {
        id: 'project-1',
        version: 1,
        snapshot: { ...EMPTY_PROJECT_SNAPSHOT, schemaVersion: 1 } as any,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('syncs only the current snapshot schema for members', async () => {
    const repository = {
      findById: async () => ({ id: 'project-1', version: 1, snapshot: EMPTY_PROJECT_SNAPSHOT }),
      findMember: async () => ({ projectId: 'project-1', userId: 'user-1', role: 'non_manager' }),
      updateSnapshotIfVersionMatches: async (_id: string, expectedVersion: number, snapshot: typeof EMPTY_PROJECT_SNAPSHOT) => ({
        id: 'project-1',
        version: expectedVersion + 1,
        snapshot,
      }),
    } as any;
    const useCase = new SyncProjectUseCase(createPinoLoggerMock() as any, repository);

    const nextSnapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, linkedAgentRefs: ['agent:agent-1'] },
    };

    await expect(useCase.execute('user-1', { id: 'project-1', version: 1, snapshot: nextSnapshot })).resolves.toEqual({
      status: 'ok',
      version: 2,
      snapshot: nextSnapshot,
    });
  });
});

describe('TypeOrmProjectRepository', () => {
  it('creates a project and owner member in one transaction', async () => {
    const savedProject = { id: 'project-1', name: 'Shared workspace' } as any;
    const transaction = mock(async (callback: (manager: any) => Promise<unknown>) => {
      const projectRepository = {
        create: mock((project: any) => ({ ...project, entity: 'project' })),
        save: mock(async () => savedProject),
      };
      const memberRepository = {
        create: mock((member: any) => ({ ...member, entity: 'member' })),
        save: mock(async () => ({ id: 'member-1' })),
      };
      const manager = {
        getRepository: mock((entity: { name: string }) => (entity.name === 'ProjectEntity' ? projectRepository : memberRepository)),
      };

      const result = await callback(manager);

      expect(projectRepository.create).toHaveBeenCalledWith({ name: 'Shared workspace' });
      expect(projectRepository.save).toHaveBeenCalledWith({ name: 'Shared workspace', entity: 'project' });
      expect(memberRepository.create).toHaveBeenCalledWith({ projectId: 'project-1', userId: 'owner-1', role: 'manager' });
      expect(memberRepository.save).toHaveBeenCalledWith({ projectId: 'project-1', userId: 'owner-1', role: 'manager', entity: 'member' });
      return result;
    });
    const repository = new TypeOrmProjectRepository({ manager: { transaction } } as any, {} as any);

    const result = await repository.createWithOwnerMember({ name: 'Shared workspace' }, 'owner-1');

    expect(result).toBe(savedProject);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('rolls back project creation when owner member creation fails', async () => {
    const failure = new Error('member insert failed');
    const committedProjects: any[] = [];
    const transaction = mock(async (callback: (manager: any) => Promise<unknown>) => {
      const transactionProjects: any[] = [];
      const projectRepository = {
        create: mock((project: any) => project),
        save: mock(async (project: any) => {
          const savedProject = { id: 'project-1', ...project };
          transactionProjects.push(savedProject);
          return savedProject;
        }),
      };
      const memberRepository = {
        create: mock((member: any) => member),
        save: mock(async () => {
          throw failure;
        }),
      };
      const manager = {
        getRepository: mock((entity: { name: string }) => (entity.name === 'ProjectEntity' ? projectRepository : memberRepository)),
      };

      const result = await callback(manager);
      committedProjects.push(...transactionProjects);
      return result;
    });
    const repository = new TypeOrmProjectRepository({ manager: { transaction } } as any, {} as any);

    await expect(repository.createWithOwnerMember({ name: 'Shared workspace' }, 'owner-1')).rejects.toThrow(failure);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(committedProjects).toEqual([]);
  });

  it('updates snapshots only when the persisted version matches the expected version', async () => {
    const project = { id: 'project-1', version: 2, snapshot: { fresh: true } };
    const projectRepo = {
      update: mock(async () => ({ affected: 1 })),
      findOne: mock(async () => project),
    };
    const repository = new TypeOrmProjectRepository(projectRepo as any, {} as any);

    const result = await repository.updateSnapshotIfVersionMatches('project-1', 1, { fresh: true });

    expect(result?.id).toBe(project.id);
    expect(result?.version).toBe(project.version);
    expect(result?.snapshot).toEqual(project.snapshot);
    expect(projectRepo.update).toHaveBeenCalledWith({ id: 'project-1', version: 1 }, { snapshot: { fresh: true }, version: 2 });
    expect(projectRepo.findOne).toHaveBeenCalledWith({ where: { id: 'project-1' } });
  });

  it('returns null when the expected version no longer matches', async () => {
    const projectRepo = {
      update: mock(async () => ({ affected: 0 })),
      findOne: mock(async () => {
        throw new Error('should not reload');
      }),
    };
    const repository = new TypeOrmProjectRepository(projectRepo as any, {} as any);

    const result = await repository.updateSnapshotIfVersionMatches('project-1', 1, { stale: true });

    expect(result).toBeNull();
    expect(projectRepo.update).toHaveBeenCalledWith({ id: 'project-1', version: 1 }, { snapshot: { stale: true }, version: 2 });
    expect(projectRepo.findOne).not.toHaveBeenCalled();
  });
});
