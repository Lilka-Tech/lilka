import { describe, expect, it } from 'bun:test';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { CreateProjectUseCase } from '@server/api/projects/domain/use-cases/create-project.use-case';
import { DeleteProjectUseCase } from '@server/api/projects/domain/use-cases/delete-project.use-case';
import { JoinProjectByInviteUseCase } from '@server/api/projects/domain/use-cases/join-project-by-invite.use-case';
import { SyncProjectUseCase } from '@server/api/projects/domain/use-cases/sync-project.use-case';

const logger = {
  info: () => undefined,
} as any;

describe('Project membership use-cases', () => {
  it('creates a shared project with owner membership and invite code', async () => {
    const createdProjects: any[] = [];
    const repository = {
      createWithOwnerMember: async (project: any, ownerId: string) => {
        createdProjects.push({ project, ownerId });
        return { id: 'project-1', ...project };
      },
    } as any;
    const useCase = new CreateProjectUseCase(logger, repository);

    const project = await useCase.execute('owner-1', {
      name: 'Shared workspace',
      emoji: 'S',
      description: 'Team space',
      visibility: 'shared',
      snapshot: { files: [] },
    });

    expect(project.id).toBe('project-1');
    expect(createdProjects).toHaveLength(1);
    expect(createdProjects[0].ownerId).toBe('owner-1');
    expect(createdProjects[0].project).toMatchObject({
      name: 'Shared workspace',
      emoji: 'S',
      description: 'Team space',
      visibility: 'shared',
      ownerId: 'owner-1',
      snapshot: { files: [] },
      version: 1,
    });
    expect(createdProjects[0].project.inviteCode).toMatch(/^[a-f0-9]{16}$/);
  });

  it('creates a private project without an invite code', async () => {
    const createdProjects: any[] = [];
    const repository = {
      createWithOwnerMember: async (project: any, ownerId: string) => {
        createdProjects.push({ project, ownerId });
        return { id: 'project-1', ...project };
      },
    } as any;
    const useCase = new CreateProjectUseCase(logger, repository);

    await useCase.execute('owner-1', {
      name: 'Private workspace',
      visibility: 'private',
      snapshot: { local: true },
    });

    expect(createdProjects[0].ownerId).toBe('owner-1');
    expect(createdProjects[0].project).toMatchObject({
      emoji: null,
      description: null,
      inviteCode: null,
      ownerId: 'owner-1',
      version: 1,
    });
  });

  it('blocks sync for users outside the project membership', async () => {
    const project = { id: 'project-1', version: 1, snapshot: { a: 1 } };
    const repository = {
      findById: async () => project,
      findMember: async () => null,
      updateSnapshotIfVersionMatches: async () => {
        throw new Error('should not update');
      },
    } as any;
    const useCase = new SyncProjectUseCase(logger, repository);

    await expect(useCase.execute('user-2', { id: 'project-1', version: 1, snapshot: { a: 2 } })).rejects.toThrow(NotFoundException);
  });

  it('returns a conflict when a member syncs with a stale version', async () => {
    const project = { id: 'project-1', version: 3, snapshot: { current: true } };
    const repository = {
      findById: async () => project,
      findMember: async () => ({ projectId: 'project-1', userId: 'user-1', role: 'editor' }),
      updateSnapshotIfVersionMatches: async () => {
        throw new Error('should not update');
      },
    } as any;
    const useCase = new SyncProjectUseCase(logger, repository);

    const result = await useCase.execute('user-1', { id: 'project-1', version: 2, snapshot: { stale: true } });

    expect(result).toEqual({ status: 'conflict', version: 3, snapshot: { current: true } });
  });

  it('allows project members to sync current snapshots', async () => {
    const project: { id: string; version: number; snapshot: Record<string, unknown> } = { id: 'project-1', version: 1, snapshot: { old: true } };
    const repository = {
      findById: async () => project,
      findMember: async () => ({ projectId: 'project-1', userId: 'user-1', role: 'editor' }),
      updateSnapshotIfVersionMatches: async (_id: string, expectedVersion: number, snapshot: Record<string, unknown>) => ({
        ...project,
        version: expectedVersion + 1,
        snapshot,
      }),
    } as any;
    const useCase = new SyncProjectUseCase(logger, repository);

    const result = await useCase.execute('user-1', { id: 'project-1', version: 1, snapshot: { fresh: true } });

    expect(result).toEqual({ status: 'ok', version: 2, snapshot: { fresh: true } });
  });

  it('returns a conflict when the atomic version update loses the race', async () => {
    let findCalls = 0;
    const repository = {
      findById: async () => {
        findCalls += 1;
        return findCalls === 1 ? { id: 'project-1', version: 1, snapshot: { old: true } } : { id: 'project-1', version: 2, snapshot: { concurrent: true } };
      },
      findMember: async () => ({ projectId: 'project-1', userId: 'user-1', role: 'editor' }),
      updateSnapshotIfVersionMatches: async () => null,
    } as any;
    const useCase = new SyncProjectUseCase(logger, repository);

    const result = await useCase.execute('user-1', { id: 'project-1', version: 1, snapshot: { fresh: true } });

    expect(result).toEqual({ status: 'conflict', version: 2, snapshot: { concurrent: true } });
  });

  it('returns one ok and one conflict for concurrent syncs based on the same version', async () => {
    const project: { id: string; version: number; snapshot: Record<string, unknown> } = { id: 'project-1', version: 1, snapshot: { old: true } };
    let updateCalls = 0;
    let releaseUpdates!: () => void;
    const updatesReady = new Promise<void>((resolve) => {
      releaseUpdates = resolve;
    });
    const repository = {
      findById: async () => ({ ...project, snapshot: { ...project.snapshot } }),
      findMember: async () => ({ projectId: 'project-1', userId: 'user-1', role: 'editor' }),
      updateSnapshotIfVersionMatches: async (_id: string, expectedVersion: number, snapshot: Record<string, unknown>) => {
        updateCalls += 1;
        if (updateCalls === 2) releaseUpdates();
        await updatesReady;

        if (project.version !== expectedVersion) return null;

        project.snapshot = snapshot;
        project.version = expectedVersion + 1;
        return { ...project };
      },
    } as any;
    const useCase = new SyncProjectUseCase(logger, repository);

    const results = await Promise.all([
      useCase.execute('user-1', { id: 'project-1', version: 1, snapshot: { first: true } }),
      useCase.execute('user-1', { id: 'project-1', version: 1, snapshot: { second: true } }),
    ]);

    expect(results).toContainEqual({ status: 'ok', version: 2, snapshot: { first: true } });
    expect(results).toContainEqual({ status: 'conflict', version: 2, snapshot: { first: true } });
  });

  it('blocks non-owners from deleting projects', async () => {
    const repository = {
      findById: async () => ({ id: 'project-1', ownerId: 'owner-1' }),
      delete: async () => {
        throw new Error('should not delete');
      },
    } as any;
    const useCase = new DeleteProjectUseCase(logger, repository);

    await expect(useCase.execute('user-2', 'project-1')).rejects.toThrow(ForbiddenException);
  });

  it('joins a shared project by invite as editor', async () => {
    const addedMembers: any[] = [];
    const repository = {
      findByInviteCode: async () => ({ id: 'project-1', inviteCode: 'abc' }),
      findMember: async () => null,
      addMember: async (member: any) => addedMembers.push(member),
    } as any;
    const useCase = new JoinProjectByInviteUseCase(logger, repository);

    const project = await useCase.execute('user-2', 'abc');

    expect(project.id).toBe('project-1');
    expect(addedMembers).toEqual([{ projectId: 'project-1', userId: 'user-2', role: 'editor' }]);
  });

  it('rejects duplicate invite joins', async () => {
    const repository = {
      findByInviteCode: async () => ({ id: 'project-1', inviteCode: 'abc' }),
      findMember: async () => ({ projectId: 'project-1', userId: 'user-2', role: 'editor' }),
      addMember: async () => {
        throw new Error('should not add member');
      },
    } as any;
    const useCase = new JoinProjectByInviteUseCase(logger, repository);

    await expect(useCase.execute('user-2', 'abc')).rejects.toThrow(ConflictException);
  });
});
