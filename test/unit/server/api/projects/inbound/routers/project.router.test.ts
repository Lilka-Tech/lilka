import { describe, expect, it, mock } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import { ProjectRouter } from '@/server/api/projects/inbound/routers/project.router';

const deniedMembership = () => ({
  require: mock(async () => {
    throw new ForbiddenException('Project permission denied');
  }),
});

const allowedMembership = () => ({ require: mock(async () => ({ role: 'manager' as const })) });

describe('ProjectRouter manager-role gating', () => {
  it('denies a Non-Manager from setting a member role and never invokes the use-case', async () => {
    const setRole = mock(async () => undefined);
    const membership = deniedMembership();
    const router = {
      logger: { info: () => undefined },
      currentApiUser: { requireUserId: async () => 'guest' },
      membership,
      manageProjectMemberUseCase: { setRole },
    };

    await expect(
      ProjectRouter.prototype.setProjectMemberRole.call(router as never, {} as never, { projectId: 'p1', userId: 'target', role: 'manager' } as never),
    ).rejects.toThrow('Project permission denied');
    expect(membership.require).toHaveBeenCalledWith('guest', 'p1', 'members:manage');
    expect(setRole).not.toHaveBeenCalled();
  });

  it('denies a Non-Manager from creating an invite and never invokes the use-case', async () => {
    const execute = mock(async () => ({ invite: {}, token: 't' }));
    const membership = deniedMembership();
    const router = {
      logger: { info: () => undefined },
      currentApiUser: { requireUserId: async () => 'guest' },
      membership,
      createProjectInviteUseCase: { execute },
    };

    await expect(ProjectRouter.prototype.createProjectInvite.call(router as never, {} as never, 'p1' as never)).rejects.toThrow('Project permission denied');
    expect(membership.require).toHaveBeenCalledWith('guest', 'p1', 'members:manage');
    expect(execute).not.toHaveBeenCalled();
  });

  it('allows a Manager to set a member role after the gate passes', async () => {
    const setRole = mock(async () => undefined);
    const membership = allowedMembership();
    const router = {
      logger: { info: () => undefined },
      currentApiUser: { requireUserId: async () => 'owner' },
      membership,
      manageProjectMemberUseCase: { setRole },
    };

    const result = await ProjectRouter.prototype.setProjectMemberRole.call(
      router as never,
      {} as never,
      { projectId: 'p1', userId: 'target', role: 'non_manager' } as never,
    );

    expect(membership.require).toHaveBeenCalledWith('owner', 'p1', 'members:manage');
    expect(setRole).toHaveBeenCalledWith('owner', 'p1', 'target', 'non_manager');
    expect(result).toEqual({ success: true });
  });
});
