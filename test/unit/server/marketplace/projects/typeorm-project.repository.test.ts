import { describe, expect, it, mock } from 'bun:test';
import { TypeOrmProjectRepository } from '@server/api/projects/outbound/adapters/typeorm-project.repository';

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
    const projectRepo = {
      manager: { transaction },
    };
    const repository = new TypeOrmProjectRepository(projectRepo as any, {} as any);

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
    expect(projectRepo.update).toHaveBeenCalledWith(
      { id: 'project-1', version: 1 },
      {
        snapshot: { fresh: true },
        version: 2,
      },
    );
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
    expect(projectRepo.update).toHaveBeenCalledWith(
      { id: 'project-1', version: 1 },
      {
        snapshot: { stale: true },
        version: 2,
      },
    );
    expect(projectRepo.findOne).not.toHaveBeenCalled();
  });
});
