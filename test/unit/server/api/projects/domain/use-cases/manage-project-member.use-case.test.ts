import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, mock } from 'bun:test';
import { ManageProjectMemberUseCase } from '@/server/api/projects/domain/use-cases/manage-project-member.use-case';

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
