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
import { ManageProjectMemberUseCase } from '@server/api/projects/domain/use-cases/manage-project-member.use-case';
import { QueryProjectByIdUseCase } from '@server/api/projects/domain/use-cases/query-project-by-id.use-case';
import { RevokeProjectInviteUseCase } from '@server/api/projects/domain/use-cases/revoke-project-invite.use-case';
import { RotateProjectInviteUseCase } from '@server/api/projects/domain/use-cases/rotate-project-invite.use-case';
import { SyncProjectUseCase } from '@server/api/projects/domain/use-cases/sync-project.use-case';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';
import { createPinoLoggerMock } from '../../../utils/logger.mock';

const sharedProject = { id: 'project-1', ownerId: 'owner-1', visibility: 'shared' };

describe('Project membership use-cases', () => {
  it('creates a shared project with owner membership but no persistent invite secret', async () => {
    const createdProjects: any[] = [];
    const repository = {
      createWithOwnerMember: async (project: any, ownerId: string) => {
        createdProjects.push({ project, ownerId });
        return { id: 'project-1', ...project };
      },
    } as any;
    const useCase = new CreateProjectUseCase(createPinoLoggerMock() as any, repository);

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
    const useCase = new CreateProjectUseCase(createPinoLoggerMock() as any, repository);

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
      findById: async () => sharedProject,
      createInvite: async (invite: any) => {
        saved = { id: 'invite-1', createdAt: now, ...invite };
        return saved;
      },
    } as any;
    const useCase = new CreateProjectInviteUseCase(createPinoLoggerMock() as any, repository);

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
    const useCase = new SyncProjectUseCase(createPinoLoggerMock() as any, repository);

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
    const useCase = new SyncProjectUseCase(createPinoLoggerMock() as any, repository);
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
    const useCase = new SyncProjectUseCase(createPinoLoggerMock() as any, repository);

    const staleSnapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, linkedAgentRefs: ['agent:stale-agent'] },
    };
    const result = await useCase.execute('user-1', { id: 'project-1', version: 2, snapshot: staleSnapshot });

    expect(result).toEqual({ status: 'conflict', version: 3, snapshot: EMPTY_PROJECT_SNAPSHOT });
  });

  it('allows project members to sync current snapshots', async () => {
    const project = { id: 'project-1', version: 1, snapshot: EMPTY_PROJECT_SNAPSHOT };
    const repository = {
      findById: async () => project,
      findMember: async () => ({ projectId: 'project-1', userId: 'user-1', role: 'non_manager' }),
      updateSnapshotIfVersionMatches: async (_id: string, expectedVersion: number, snapshot: typeof EMPTY_PROJECT_SNAPSHOT) => ({
        ...project,
        version: expectedVersion + 1,
        snapshot,
      }),
    } as any;
    const useCase = new SyncProjectUseCase(createPinoLoggerMock() as any, repository);

    const nextSnapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, linkedAgentRefs: ['agent:agent-1'] },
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
                meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, linkedAgentRefs: ['agent:concurrent-agent'] },
              },
            };
      },
      findMember: async () => ({ projectId: 'project-1', userId: 'user-1', role: 'non_manager' }),
      updateSnapshotIfVersionMatches: async () => null,
    } as any;
    const useCase = new SyncProjectUseCase(createPinoLoggerMock() as any, repository);

    const nextSnapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, linkedAgentRefs: ['agent:fresh-agent'] },
    };
    const result = await useCase.execute('user-1', { id: 'project-1', version: 1, snapshot: nextSnapshot });

    expect(result).toEqual({
      status: 'conflict',
      version: 2,
      snapshot: {
        ...EMPTY_PROJECT_SNAPSHOT,
        meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, linkedAgentRefs: ['agent:concurrent-agent'] },
      },
    });
  });

  it('returns one ok and one conflict for concurrent syncs based on the same version', async () => {
    const project = { id: 'project-1', version: 1, snapshot: EMPTY_PROJECT_SNAPSHOT };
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
    const useCase = new SyncProjectUseCase(createPinoLoggerMock() as any, repository);

    const firstSnapshot = { ...EMPTY_PROJECT_SNAPSHOT, meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, linkedAgentRefs: ['agent:first-agent'] } };
    const secondSnapshot = { ...EMPTY_PROJECT_SNAPSHOT, meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, linkedAgentRefs: ['agent:second-agent'] } };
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
    const useCase = new DeleteProjectUseCase(createPinoLoggerMock() as any, repository);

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
    const useCase = new JoinProjectByInviteUseCase(createPinoLoggerMock() as any, repository);

    const project = await useCase.execute('user-2', 'a'.repeat(43));

    expect(project.id).toBe('project-1');
    expect(receivedHash).toBe(hashProjectInviteToken('a'.repeat(43)));
  });

  it('returns the project for duplicate invite joins so retries are safe', async () => {
    const repository = {
      joinByActiveInvite: async () => ({ status: 'already-member', project: { id: 'project-1' } }),
    } as any;
    const useCase = new JoinProjectByInviteUseCase(createPinoLoggerMock() as any, repository);

    await expect(useCase.execute('user-2', 'abc')).resolves.toEqual({ id: 'project-1' });
  });
});

describe('Marketplace project sharing v0', () => {
  it('allows only the owner to create, revoke, or administer project access', async () => {
    const repository = {
      findById: async () => sharedProject,
      createInvite: async (input: any) => ({ id: 'invite-1', createdAt: new Date(), ...input }),
    } as any;
    await expect(new CreateProjectInviteUseCase(createPinoLoggerMock() as any, repository).execute('member-1', 'project-1')).rejects.toThrow(
      ForbiddenException,
    );

    const revoke = new RevokeProjectInviteUseCase({ findById: async () => sharedProject, revokeInvite: async () => true } as any);
    await expect(revoke.execute('member-1', 'project-1', 'invite-1')).rejects.toThrow(ForbiddenException);

    const denyMembership = {
      require: async () => {
        throw new ForbiddenException('Project permission denied');
      },
    } as any;
    const members = new ManageProjectMemberUseCase({ findById: async () => sharedProject, updateMemberRole: async () => true } as any, denyMembership);
    await expect(members.setRole('member-1', 'project-1', 'user-2', 'non_manager')).rejects.toThrow(ForbiddenException);
  });

  it('rejects invites for private projects', async () => {
    const useCase = new CreateProjectInviteUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ ...sharedProject, visibility: 'private' }),
        createInvite: async () => {
          throw new Error('must not create');
        },
      } as any,
    );
    await expect(useCase.execute('owner-1', 'project-1')).rejects.toThrow(ForbiddenException);
  });

  it('does not disclose whether a rejected token was expired, revoked, or unknown', async () => {
    for (const status of ['invalid'] as const) {
      const useCase = new JoinProjectByInviteUseCase(createPinoLoggerMock() as any, { joinByActiveInvite: async () => ({ status }) } as any);
      await expect(useCase.execute('user-2', 'a'.repeat(43))).rejects.toThrow(NotFoundException);
    }
  });

  it('treats duplicate concurrent joins as an idempotent success', async () => {
    let first = true;
    const useCase = new JoinProjectByInviteUseCase(
      createPinoLoggerMock() as any,
      {
        joinByActiveInvite: async () => {
          if (first) {
            first = false;
            return { status: 'joined', project: sharedProject };
          }
          return { status: 'already-member', project: sharedProject };
        },
      } as any,
    );
    const results = await Promise.allSettled([useCase.execute('user-2', 'a'.repeat(43)), useCase.execute('user-2', 'a'.repeat(43))]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(2);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(0);
  });

  it('does not allow an owner to remove or demote themselves', async () => {
    const allowMembership = { require: async () => ({ role: 'manager' as const }) } as any;
    const useCase = new ManageProjectMemberUseCase(
      { findById: async () => sharedProject, findMembers: async () => [{ userId: 'owner-1', role: 'manager' }] } as any,
      allowMembership,
    );
    await expect(useCase.remove('owner-1', 'project-1', 'owner-1')).rejects.toThrow();
    await expect(useCase.setRole('owner-1', 'project-1', 'owner-1', 'non_manager')).rejects.toThrow();
  });

  it('rotates an invite by revoking it before revealing the replacement', async () => {
    const calls: string[] = [];
    const useCase = new RotateProjectInviteUseCase(
      { execute: async () => calls.push('revoke') } as any,
      {
        execute: async () => {
          calls.push('create');
          return { invite: { id: 'new' }, token: 'replacement' };
        },
      } as any,
    );
    const result = await useCase.execute('owner-1', 'project-1', 'old');
    expect(calls).toEqual(['revoke', 'create']);
    expect(result.token).toBe('replacement');
  });
});

describe('QueryProjectByIdUseCase', () => {
  const projectRecord = {
    id: 'project-1',
    name: 'Shared workspace',
    emoji: null,
    description: null,
    visibility: 'shared',
    ownerId: 'owner-1',
    inviteCode: 'invite',
    snapshot: EMPTY_PROJECT_SNAPSHOT,
    version: 1,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  it('returns a project for members', async () => {
    const repository = {
      findById: async () => projectRecord,
      findMember: async () => ({ projectId: 'project-1', userId: 'user-1', role: 'non_manager' }),
    } as any;
    const useCase = new QueryProjectByIdUseCase(createPinoLoggerMock() as any, repository);

    await expect(useCase.execute('user-1', 'project-1')).resolves.toBe(projectRecord);
  });

  it('rejects users who are not project members', async () => {
    const repository = {
      findById: async () => projectRecord,
      findMember: async () => null,
    } as any;
    const useCase = new QueryProjectByIdUseCase(createPinoLoggerMock() as any, repository);

    await expect(useCase.execute('user-2', 'project-1')).rejects.toThrow(NotFoundException);
  });

  it('rejects unknown projects', async () => {
    const repository = {
      findById: async () => null,
      findMember: async () => {
        throw new Error('should not check membership');
      },
    } as any;
    const useCase = new QueryProjectByIdUseCase(createPinoLoggerMock() as any, repository);

    await expect(useCase.execute('user-1', 'missing-project')).rejects.toThrow(NotFoundException);
  });
});
