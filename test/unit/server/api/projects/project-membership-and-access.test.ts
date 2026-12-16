import { describe, expect, it, mock } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import { ProjectAccessPolicy, type ProjectPermission } from '@/server/api/projects/domain/policies/project-access.policy';
import { ProjectMembershipService } from '@/server/api/projects/domain/services/project-membership.service';
import { CreateProjectInviteUseCase } from '@/server/api/projects/domain/use-cases/create-project-invite.use-case';
import { ManageProjectMemberUseCase } from '@/server/api/projects/domain/use-cases/manage-project-member.use-case';
import { ProjectRouter } from '@/server/api/projects/inbound/routers/project.router';
import { TypeOrmProjectRepository } from '@/server/api/projects/outbound/adapters/typeorm-project.repository';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

const ALL_PERMISSIONS: ProjectPermission[] = ['project:read', 'project:manage', 'members:manage', 'secrets:read', 'secrets:write', 'resources:write'];
const OWNER_ID = 'owner-uuid';
const MANAGER_ID = 'manager-uuid';
const MEMBER_ID = 'member-uuid';
const PROJECT_ID = 'project-uuid';
const project = { id: PROJECT_ID, ownerId: OWNER_ID };

const allowMembership = () => ({ require: mock(async () => ({ role: 'manager' as const })) }) as any;
const denyMembership = () =>
  ({
    require: mock(async () => {
      throw new ForbiddenException('Project permission denied');
    }),
  }) as any;

describe('ProjectAccessPolicy', () => {
  describe('manager', () => {
    for (const permission of ALL_PERMISSIONS) {
      it(`allows ${permission}`, () => {
        expect(ProjectAccessPolicy.allows('manager', permission)).toBe(true);
      });
    }
  });

  describe('non_manager', () => {
    it('allows project:read', () => {
      expect(ProjectAccessPolicy.allows('non_manager', 'project:read')).toBe(true);
    });

    it('allows resources:write', () => {
      expect(ProjectAccessPolicy.allows('non_manager', 'resources:write')).toBe(true);
    });

    it('denies project:manage', () => {
      expect(ProjectAccessPolicy.allows('non_manager', 'project:manage')).toBe(false);
    });

    it('denies members:manage', () => {
      expect(ProjectAccessPolicy.allows('non_manager', 'members:manage')).toBe(false);
    });

    it('denies secrets:read', () => {
      expect(ProjectAccessPolicy.allows('non_manager', 'secrets:read')).toBe(false);
    });

    it('denies secrets:write', () => {
      expect(ProjectAccessPolicy.allows('non_manager', 'secrets:write')).toBe(false);
    });
  });
});

describe('ProjectMembershipService', () => {
  describe('resolveRole', () => {
    it('resolves the owner as manager without a member lookup', async () => {
      const repository = {
        findById: mock(async () => project),
        findMember: mock(async () => null),
      } as any;
      const service = new ProjectMembershipService(repository);

      expect(await service.resolveRole(OWNER_ID, PROJECT_ID)).toBe('manager');
    });

    it('resolves a member to their stored role', async () => {
      const repository = {
        findById: mock(async () => project),
        findMember: mock(async () => ({ userId: MEMBER_ID, role: 'non_manager' })),
      } as any;
      const service = new ProjectMembershipService(repository);

      expect(await service.resolveRole(MEMBER_ID, PROJECT_ID)).toBe('non_manager');
    });

    it('returns null (fail-closed) when the project cannot be found', async () => {
      const repository = {
        findById: mock(async () => null),
        findMember: mock(async () => null),
      } as any;
      const service = new ProjectMembershipService(repository);

      expect(await service.resolveRole(MEMBER_ID, PROJECT_ID)).toBeNull();
    });

    it('returns null (fail-closed) when membership is unresolved', async () => {
      const repository = {
        findById: mock(async () => project),
        findMember: mock(async () => null),
      } as any;
      const service = new ProjectMembershipService(repository);

      expect(await service.resolveRole(MEMBER_ID, PROJECT_ID)).toBeNull();
    });
  });

  describe('require', () => {
    it('returns the role when the permission is allowed', async () => {
      const repository = {
        findById: mock(async () => project),
        findMember: mock(async () => ({ userId: MEMBER_ID, role: 'non_manager' })),
      } as any;
      const service = new ProjectMembershipService(repository);

      expect(await service.require(MEMBER_ID, PROJECT_ID, 'resources:write')).toEqual({ role: 'non_manager' });
    });

    it('throws ForbiddenException when the role denies the permission', async () => {
      const repository = {
        findById: mock(async () => project),
        findMember: mock(async () => ({ userId: MEMBER_ID, role: 'non_manager' })),
      } as any;
      const service = new ProjectMembershipService(repository);

      await expect(service.require(MEMBER_ID, PROJECT_ID, 'members:manage')).rejects.toThrow('Project permission denied');
    });

    it('throws ForbiddenException (fail-closed) when membership is unresolved', async () => {
      const repository = {
        findById: mock(async () => project),
        findMember: mock(async () => null),
      } as any;
      const service = new ProjectMembershipService(repository);

      await expect(service.require(MEMBER_ID, PROJECT_ID, 'resources:write')).rejects.toThrow('Project permission denied');
    });

    it('re-evaluates the role on each request: denies members:manage after a demotion following a first-call success', async () => {
      const findMember = mock(async () => ({ userId: MEMBER_ID, role: 'manager' }));
      const repository = {
        findById: mock(async () => project),
        findMember,
      } as any;
      const service = new ProjectMembershipService(repository);

      expect(await service.require(MEMBER_ID, PROJECT_ID, 'members:manage')).toEqual({ role: 'manager' });

      findMember.mockImplementation(async () => ({ userId: MEMBER_ID, role: 'non_manager' }));

      await expect(service.require(MEMBER_ID, PROJECT_ID, 'members:manage')).rejects.toThrow(ForbiddenException);
    });
  });
});

describe('CreateProjectInviteUseCase & TypeOrmProjectRepository', () => {
  it('creates the invite with the non_manager default role', async () => {
    let saved: { role?: string } = {};
    const repository = {
      findById: async () => ({ id: 'project-1', ownerId: 'owner-1', visibility: 'shared' }),
      createInvite: mock(async (invite: any) => {
        saved = invite;
        return { id: 'invite-1', createdAt: new Date(), ...invite };
      }),
    } as any;
    const useCase = new CreateProjectInviteUseCase(createPinoLoggerMock() as any, repository);

    await useCase.execute('owner-1', 'project-1');

    expect(saved.role).toBe('non_manager');
  });

  it('creates the owner member row with the manager role', async () => {
    let createdMember: unknown;
    const transaction = mock(async (callback: (manager: any) => Promise<unknown>) => {
      const projectRepository = {
        create: (input: any) => input,
        save: async (input: any) => ({ id: 'project-1', ...input }),
      };
      const memberRepository = {
        create: (member: any) => {
          createdMember = member;
          return member;
        },
        save: async (member: any) => member,
      };
      const manager = {
        getRepository: (entity: { name: string }) => (entity.name === 'ProjectEntity' ? projectRepository : memberRepository),
      };
      return callback(manager);
    });
    const repository = new TypeOrmProjectRepository({ manager: { transaction } } as any, {} as any, {} as any);

    await repository.createWithOwnerMember({ name: 'Workspace' }, 'owner-1');

    expect(createdMember).toEqual({ projectId: 'project-1', userId: 'owner-1', role: 'manager' });
  });
});

describe('ManageProjectMemberUseCase', () => {
  describe('setRole', () => {
    it('allows a Manager to promote a Non-Manager to manager', async () => {
      const repository = {
        findById: mock(async () => project),
        findMembers: mock(async () => [{ userId: OWNER_ID, role: 'manager' }]),
        updateMemberRole: mock(async () => true),
      } as any;
      const useCase = new ManageProjectMemberUseCase(repository, allowMembership());

      await useCase.setRole(OWNER_ID, PROJECT_ID, MEMBER_ID, 'manager');

      expect(repository.updateMemberRole).toHaveBeenCalledWith(PROJECT_ID, MEMBER_ID, 'manager');
    });

    it('allows a Manager to demote another Manager to non_manager', async () => {
      const repository = {
        findById: mock(async () => project),
        findMembers: mock(async () => [
          { userId: OWNER_ID, role: 'manager' },
          { userId: MANAGER_ID, role: 'manager' },
        ]),
        updateMemberRole: mock(async () => true),
      } as any;
      const useCase = new ManageProjectMemberUseCase(repository, allowMembership());

      await useCase.setRole(OWNER_ID, PROJECT_ID, MANAGER_ID, 'non_manager');

      expect(repository.updateMemberRole).toHaveBeenCalledWith(PROJECT_ID, MANAGER_ID, 'non_manager');
    });

    it('denies a Non-Manager and does not modify any role', async () => {
      const repository = {
        findById: mock(async () => project),
        findMembers: mock(async () => []),
        updateMemberRole: mock(async () => true),
      } as any;
      const useCase = new ManageProjectMemberUseCase(repository, denyMembership());

      await expect(useCase.setRole(MEMBER_ID, PROJECT_ID, MANAGER_ID, 'manager')).rejects.toThrow('Project permission denied');
      expect(repository.updateMemberRole).not.toHaveBeenCalled();
    });

    it('rejects changing the owner role', async () => {
      const repository = {
        findById: mock(async () => project),
        findMembers: mock(async () => [{ userId: OWNER_ID, role: 'manager' }]),
        updateMemberRole: mock(async () => true),
      } as any;
      const useCase = new ManageProjectMemberUseCase(repository, allowMembership());

      await expect(useCase.setRole(OWNER_ID, PROJECT_ID, OWNER_ID, 'non_manager')).rejects.toThrow('The owner role cannot be changed');
      expect(repository.updateMemberRole).not.toHaveBeenCalled();
    });

    it('rejects demoting the only Manager (last-Manager guard)', async () => {
      const repository = {
        findById: mock(async () => ({ id: PROJECT_ID, ownerId: 'other-owner' })),
        findMembers: mock(async () => [{ userId: MANAGER_ID, role: 'manager' }]),
        updateMemberRole: mock(async () => true),
      } as any;
      const useCase = new ManageProjectMemberUseCase(repository, allowMembership());

      await expect(useCase.setRole(MANAGER_ID, PROJECT_ID, MANAGER_ID, 'non_manager')).rejects.toThrow('The project must keep a Manager');
      expect(repository.updateMemberRole).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when the member does not exist', async () => {
      const repository = {
        findById: mock(async () => project),
        findMembers: mock(async () => [{ userId: OWNER_ID, role: 'manager' }]),
        updateMemberRole: mock(async () => false),
      } as any;
      const useCase = new ManageProjectMemberUseCase(repository, allowMembership());

      await expect(useCase.setRole(OWNER_ID, PROJECT_ID, MEMBER_ID, 'manager')).rejects.toThrow('Member not found');
    });
  });

  describe('remove', () => {
    it('allows a Manager to remove a member', async () => {
      const repository = {
        findById: mock(async () => project),
        removeMember: mock(async () => true),
      } as any;
      const useCase = new ManageProjectMemberUseCase(repository, allowMembership());

      await useCase.remove(OWNER_ID, PROJECT_ID, MEMBER_ID);

      expect(repository.removeMember).toHaveBeenCalledWith(PROJECT_ID, MEMBER_ID);
    });

    it('denies a Non-Manager from removing a member', async () => {
      const repository = {
        findById: mock(async () => project),
        removeMember: mock(async () => true),
      } as any;
      const useCase = new ManageProjectMemberUseCase(repository, denyMembership());

      await expect(useCase.remove(MEMBER_ID, PROJECT_ID, MANAGER_ID)).rejects.toThrow('Project permission denied');
      expect(repository.removeMember).not.toHaveBeenCalled();
    });

    it('rejects removing the owner', async () => {
      const repository = {
        findById: mock(async () => project),
        removeMember: mock(async () => true),
      } as any;
      const useCase = new ManageProjectMemberUseCase(repository, allowMembership());

      await expect(useCase.remove(OWNER_ID, PROJECT_ID, OWNER_ID)).rejects.toThrow('The owner cannot be removed');
      expect(repository.removeMember).not.toHaveBeenCalled();
    });
  });
});

describe('ProjectRouter manager-role gating & shared-project tenancy boundary', () => {
  it('denies a Non-Manager from setting a member role and never invokes the use-case', async () => {
    const setRole = mock(async () => undefined);
    const membership = denyMembership();
    const router = {
      logger: createPinoLoggerMock(),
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
    const membership = denyMembership();
    const router = {
      logger: createPinoLoggerMock(),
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
    const membership = allowMembership();
    const router = {
      logger: createPinoLoggerMock(),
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

  it('lists memberships across owner tenants after validating the caller tenant permission', async () => {
    const execute = mock(async (_userId: string, tenantId?: string) => {
      expect(tenantId).toBeUndefined();
      return [];
    });
    const router = {
      logger: createPinoLoggerMock(),
      currentTenant: { require: async () => ({ userId: 'guest', tenantId: 'guest-personal-tenant' }) },
      listMyProjectsUseCase: { execute },
    };
    await ProjectRouter.prototype.listMyProjects.call(router as never, {} as never);
    expect(execute).toHaveBeenCalledWith('guest');
  });

  it('queries a shared project by membership without requiring the guest tenant to own it', async () => {
    const execute = mock(async (_userId: string, _projectId: string, tenantId?: string) => {
      expect(tenantId).toBeUndefined();
      return {
        id: 'shared',
        name: 'Shared',
        emoji: null,
        description: null,
        visibility: 'shared',
        ownerId: 'owner',
        snapshot: {},
        version: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    });
    const router = {
      logger: createPinoLoggerMock(),
      currentTenant: { require: async () => ({ userId: 'guest', tenantId: 'guest-personal-tenant' }) },
      queryProjectByIdUseCase: { execute },
    };
    const result = await ProjectRouter.prototype.queryProjectById.call(router as never, {} as never, 'shared');
    expect(result.id).toBe('shared');
    expect(execute).toHaveBeenCalledWith('guest', 'shared');
  });
});
