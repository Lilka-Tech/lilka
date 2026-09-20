import { describe, expect, it } from 'bun:test';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { CreateProjectUseCase } from '@server/api/projects/domain/use-cases/create-project.use-case';
import {
  CreateProjectInviteUseCase,
  hashProjectInviteToken,
  PROJECT_INVITE_TTL_MS,
} from '@server/api/projects/domain/use-cases/create-project-invite.use-case';
import { DeleteProjectUseCase } from '@server/api/projects/domain/use-cases/delete-project.use-case';
import { JoinProjectByInviteUseCase } from '@server/api/projects/domain/use-cases/join-project-by-invite.use-case';
import { SyncProjectUseCase } from '@server/api/projects/domain/use-cases/sync-project.use-case';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

const logger = {
  info: () => undefined,
} as any;

describe('Project membership use-cases', () => {
  it('creates a shared project with owner membership but no persistent invite secret', async () => {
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
      snapshot: EMPTY_PROJECT_SNAPSHOT,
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
      snapshot: EMPTY_PROJECT_SNAPSHOT,
      version: 1,
    });
    expect(createdProjects[0].project).not.toHaveProperty('inviteCode');
  });

  it('creates a private project without an invite secret', async () => {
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
      snapshot: EMPTY_PROJECT_SNAPSHOT,
    });

    expect(createdProjects[0].ownerId).toBe('owner-1');
    expect(createdProjects[0].project).toMatchObject({
      emoji: null,
      description: null,
      ownerId: 'owner-1',
      version: 1,
    });
  });

  it('creates a one-time-revealed 256-bit invite token with a seven day expiry', async () => {
    const now = new Date('2026-07-29T12:00:00.000Z');
    let saved: any;
    const repository = {
      findById: async () => ({ id: 'project-1', ownerId: 'owner-1', visibility: 'shared' }),
      createInvite: async (invite: any) => {
        saved = { id: 'invite-1', createdAt: now, ...invite };
        return saved;
      },
    } as any;
    const useCase = new CreateProjectInviteUseCase(logger, repository);

    const result = await useCase.execute('owner-1', 'project-1', now);

    expect(result.token).toHaveLength(43);
    expect(saved.tokenHash).toBe(hashProjectInviteToken(result.token));
    expect(saved.tokenHash).not.toBe(result.token);
    expect(saved.expiresAt).toEqual(new Date(now.getTime() + PROJECT_INVITE_TTL_MS));
    expect(saved.role).toBe('non_manager');
  });

  it('blocks sync for users outside the project membership', async () => {
    const project = { id: 'project-1', version: 1, snapshot: EMPTY_PROJECT_SNAPSHOT };
    const repository = {
      findById: async () => project,
      findMember: async () => null,
      updateSnapshotIfVersionMatches: async () => {
        throw new Error('should not update');
      },
    } as any;
    const useCase = new SyncProjectUseCase(logger, repository);

    await expect(useCase.execute('user-2', { id: 'project-1', version: 1, snapshot: EMPTY_PROJECT_SNAPSHOT })).rejects.toThrow(NotFoundException);
  });

  it('allows non_manager members to change a project snapshot', async () => {
    const project = { id: 'project-1', version: 1, snapshot: EMPTY_PROJECT_SNAPSHOT };
    const repository = {
      findById: async () => project,
      findMember: async () => ({ projectId: 'project-1', userId: 'member-1', role: 'non_manager' }),
      updateSnapshotIfVersionMatches: async (_id: string, expectedVersion: number, snapshot: typeof EMPTY_PROJECT_SNAPSHOT) => ({
        ...project,
        version: expectedVersion + 1,
        snapshot,
      }),
    } as any;
    const useCase = new SyncProjectUseCase(logger, repository);
    const result = await useCase.execute('member-1', { id: 'project-1', version: 1, snapshot: EMPTY_PROJECT_SNAPSHOT });
    expect(result).toEqual({ status: 'ok', version: 2, snapshot: EMPTY_PROJECT_SNAPSHOT });
  });

  it('returns a conflict when a member syncs with a stale version', async () => {
    const project = { id: 'project-1', version: 3, snapshot: EMPTY_PROJECT_SNAPSHOT };
    const repository = {
      findById: async () => project,
      findMember: async () => ({ projectId: 'project-1', userId: 'user-1', role: 'non_manager' }),
      updateSnapshotIfVersionMatches: async () => {
        throw new Error('should not update');
      },
    } as any;
    const useCase = new SyncProjectUseCase(logger, repository);

    const staleSnapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: {
        ...EMPTY_PROJECT_SNAPSHOT.meta,
        linkedAgentRefs: ['agent:stale-agent'],
      },
    };
    const result = await useCase.execute('user-1', { id: 'project-1', version: 2, snapshot: staleSnapshot });

    expect(result).toEqual({ status: 'conflict', version: 3, snapshot: EMPTY_PROJECT_SNAPSHOT });
  });

  it('allows project members to sync current snapshots', async () => {
    const project: { id: string; version: number; snapshot: typeof EMPTY_PROJECT_SNAPSHOT } = {
      id: 'project-1',
      version: 1,
      snapshot: EMPTY_PROJECT_SNAPSHOT,
    };
    const repository = {
      findById: async () => project,
      findMember: async () => ({ projectId: 'project-1', userId: 'user-1', role: 'non_manager' }),
      updateSnapshotIfVersionMatches: async (_id: string, expectedVersion: number, snapshot: typeof EMPTY_PROJECT_SNAPSHOT) => ({
        ...project,
        version: expectedVersion + 1,
        snapshot,
      }),
    } as any;
    const useCase = new SyncProjectUseCase(logger, repository);

    const nextSnapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: {
        ...EMPTY_PROJECT_SNAPSHOT.meta,
        linkedAgentRefs: ['agent:agent-1'],
      },
    };
    const result = await useCase.execute('user-1', { id: 'project-1', version: 1, snapshot: nextSnapshot });

    expect(result).toEqual({ status: 'ok', version: 2, snapshot: nextSnapshot });
  });

  it('returns a conflict when the atomic version update loses the race', async () => {
    let findCalls = 0;
    const repository = {
      findById: async () => {
        findCalls += 1;
        return findCalls === 1
          ? { id: 'project-1', version: 1, snapshot: EMPTY_PROJECT_SNAPSHOT }
          : {
              id: 'project-1',
              version: 2,
              snapshot: {
                ...EMPTY_PROJECT_SNAPSHOT,
                meta: {
                  ...EMPTY_PROJECT_SNAPSHOT.meta,
                  linkedAgentRefs: ['agent:concurrent-agent'],
                },
              },
            };
      },
      findMember: async () => ({ projectId: 'project-1', userId: 'user-1', role: 'non_manager' }),
      updateSnapshotIfVersionMatches: async () => null,
    } as any;
    const useCase = new SyncProjectUseCase(logger, repository);

    const nextSnapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: {
        ...EMPTY_PROJECT_SNAPSHOT.meta,
        linkedAgentRefs: ['agent:fresh-agent'],
      },
    };
    const result = await useCase.execute('user-1', { id: 'project-1', version: 1, snapshot: nextSnapshot });

    expect(result).toEqual({
      status: 'conflict',
      version: 2,
      snapshot: {
        ...EMPTY_PROJECT_SNAPSHOT,
        meta: {
          ...EMPTY_PROJECT_SNAPSHOT.meta,
          linkedAgentRefs: ['agent:concurrent-agent'],
        },
      },
    });
  });

  it('returns one ok and one conflict for concurrent syncs based on the same version', async () => {
    const project: { id: string; version: number; snapshot: typeof EMPTY_PROJECT_SNAPSHOT } = {
      id: 'project-1',
      version: 1,
      snapshot: EMPTY_PROJECT_SNAPSHOT,
    };
    let updateCalls = 0;
    let releaseUpdates!: () => void;
    const updatesReady = new Promise<void>((resolve) => {
      releaseUpdates = resolve;
    });
    const repository = {
      findById: async () => ({ ...project, snapshot: { ...project.snapshot } }),
      findMember: async () => ({ projectId: 'project-1', userId: 'user-1', role: 'non_manager' }),
      updateSnapshotIfVersionMatches: async (_id: string, expectedVersion: number, snapshot: typeof EMPTY_PROJECT_SNAPSHOT) => {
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

    const firstSnapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: {
        ...EMPTY_PROJECT_SNAPSHOT.meta,
        linkedAgentRefs: ['agent:first-agent'],
      },
    };
    const secondSnapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: {
        ...EMPTY_PROJECT_SNAPSHOT.meta,
        linkedAgentRefs: ['agent:second-agent'],
      },
    };
    const results = await Promise.all([
      useCase.execute('user-1', { id: 'project-1', version: 1, snapshot: firstSnapshot }),
      useCase.execute('user-1', { id: 'project-1', version: 1, snapshot: secondSnapshot }),
    ]);

    expect(results).toContainEqual({ status: 'ok', version: 2, snapshot: firstSnapshot });
    expect(results).toContainEqual({ status: 'conflict', version: 2, snapshot: firstSnapshot });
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

  it('joins a shared project through an active hashed invite as non_manager', async () => {
    let receivedHash = '';
    const repository = {
      joinByActiveInvite: async (tokenHash: string) => {
        receivedHash = tokenHash;
        return { status: 'joined', project: { id: 'project-1' } };
      },
    } as any;
    const useCase = new JoinProjectByInviteUseCase(logger, repository);

    const project = await useCase.execute('user-2', 'a'.repeat(43));

    expect(project.id).toBe('project-1');
    expect(receivedHash).toBe(hashProjectInviteToken('a'.repeat(43)));
  });

  it('returns the project for duplicate invite joins so retries are safe', async () => {
    const repository = {
      joinByActiveInvite: async () => ({ status: 'already-member', project: { id: 'project-1' } }),
    } as any;
    const useCase = new JoinProjectByInviteUseCase(logger, repository);

    await expect(useCase.execute('user-2', 'abc')).resolves.toEqual({ id: 'project-1' });
  });
});
