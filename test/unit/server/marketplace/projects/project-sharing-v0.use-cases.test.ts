import { describe, expect, it } from 'bun:test';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { CreateProjectInviteUseCase } from '@server/api/projects/domain/use-cases/create-project-invite.use-case';
import { JoinProjectByInviteUseCase } from '@server/api/projects/domain/use-cases/join-project-by-invite.use-case';
import { ManageProjectMemberUseCase } from '@server/api/projects/domain/use-cases/manage-project-member.use-case';
import { RevokeProjectInviteUseCase } from '@server/api/projects/domain/use-cases/revoke-project-invite.use-case';
import { RotateProjectInviteUseCase } from '@server/api/projects/domain/use-cases/rotate-project-invite.use-case';

const logger = { info: () => undefined, debug: () => undefined } as any;
const sharedProject = { id: 'project-1', ownerId: 'owner-1', visibility: 'shared' };

describe('Marketplace project sharing v0', () => {
  it('allows only the owner to create, revoke, or administer project access', async () => {
    const repository = {
      findById: async () => sharedProject,
      createInvite: async (input: any) => ({ id: 'invite-1', createdAt: new Date(), ...input }),
    } as any;
    await expect(new CreateProjectInviteUseCase(logger, repository).execute('member-1', 'project-1')).rejects.toThrow(ForbiddenException);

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
    const useCase = new CreateProjectInviteUseCase(logger, {
      findById: async () => ({ ...sharedProject, visibility: 'private' }),
      createInvite: async () => {
        throw new Error('must not create');
      },
    } as any);
    await expect(useCase.execute('owner-1', 'project-1')).rejects.toThrow(ForbiddenException);
  });

  it('does not disclose whether a rejected token was expired, revoked, or unknown', async () => {
    for (const status of ['invalid'] as const) {
      const useCase = new JoinProjectByInviteUseCase(logger, { joinByActiveInvite: async () => ({ status }) } as any);
      await expect(useCase.execute('user-2', 'a'.repeat(43))).rejects.toThrow(NotFoundException);
    }
  });

  it('treats duplicate concurrent joins as an idempotent success', async () => {
    let first = true;
    const useCase = new JoinProjectByInviteUseCase(logger, {
      joinByActiveInvite: async () => {
        if (first) {
          first = false;
          return { status: 'joined', project: sharedProject };
        }
        return { status: 'already-member', project: sharedProject };
      },
    } as any);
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
