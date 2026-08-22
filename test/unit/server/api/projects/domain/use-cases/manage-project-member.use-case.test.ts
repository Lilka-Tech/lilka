import { describe, expect, it, mock } from 'bun:test';
import { ManageProjectMemberUseCase } from '@/server/api/projects/domain/use-cases/manage-project-member.use-case';

const OWNER_ID = 'owner-uuid';
const PROJECT_ID = 'project-uuid';
const MEMBER_ID = 'member-uuid';

describe('ManageProjectMemberUseCase', () => {
  const project = { id: PROJECT_ID, ownerId: OWNER_ID };

  describe('setRole', () => {
    it('allows setting role to admin', async () => {
      const repository = {
        findById: mock(async () => project),
        updateMemberRole: mock(async () => true),
      } as any;
      const useCase = new ManageProjectMemberUseCase(repository);

      await useCase.setRole(OWNER_ID, PROJECT_ID, MEMBER_ID, 'admin');

      expect(repository.updateMemberRole).toHaveBeenCalledWith(PROJECT_ID, MEMBER_ID, 'admin');
    });

    it('allows setting role to editor', async () => {
      const repository = {
        findById: mock(async () => project),
        updateMemberRole: mock(async () => true),
      } as any;
      const useCase = new ManageProjectMemberUseCase(repository);

      await useCase.setRole(OWNER_ID, PROJECT_ID, MEMBER_ID, 'editor');

      expect(repository.updateMemberRole).toHaveBeenCalledWith(PROJECT_ID, MEMBER_ID, 'editor');
    });

    it('allows setting role to viewer', async () => {
      const repository = {
        findById: mock(async () => project),
        updateMemberRole: mock(async () => true),
      } as any;
      const useCase = new ManageProjectMemberUseCase(repository);

      await useCase.setRole(OWNER_ID, PROJECT_ID, MEMBER_ID, 'viewer');

      expect(repository.updateMemberRole).toHaveBeenCalledWith(PROJECT_ID, MEMBER_ID, 'viewer');
    });

    it('throws ForbiddenException when non-owner attempts to set role', async () => {
      const repository = {
        findById: mock(async () => project),
        updateMemberRole: mock(async () => true),
      } as any;
      const useCase = new ManageProjectMemberUseCase(repository);

      await expect(useCase.setRole('not-owner', PROJECT_ID, MEMBER_ID, 'admin')).rejects.toThrow('Only the owner can manage project members');
      expect(repository.updateMemberRole).not.toHaveBeenCalled();
    });

    it('throws BadRequestException when trying to change owner role', async () => {
      const repository = {
        findById: mock(async () => project),
        updateMemberRole: mock(async () => true),
      } as any;
      const useCase = new ManageProjectMemberUseCase(repository);

      await expect(useCase.setRole(OWNER_ID, PROJECT_ID, OWNER_ID, 'viewer')).rejects.toThrow('The owner role cannot be changed');
      expect(repository.updateMemberRole).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when member not found', async () => {
      const repository = {
        findById: mock(async () => project),
        updateMemberRole: mock(async () => false),
      } as any;
      const useCase = new ManageProjectMemberUseCase(repository);

      await expect(useCase.setRole(OWNER_ID, PROJECT_ID, MEMBER_ID, 'admin')).rejects.toThrow('Member not found');
    });
  });

  describe('remove', () => {
    it('removes a member successfully', async () => {
      const repository = {
        findById: mock(async () => project),
        removeMember: mock(async () => true),
      } as any;
      const useCase = new ManageProjectMemberUseCase(repository);

      await useCase.remove(OWNER_ID, PROJECT_ID, MEMBER_ID);

      expect(repository.removeMember).toHaveBeenCalledWith(PROJECT_ID, MEMBER_ID);
    });

    it('throws BadRequestException when owner tries to remove themselves', async () => {
      const repository = {
        findById: mock(async () => project),
        removeMember: mock(async () => true),
      } as any;
      const useCase = new ManageProjectMemberUseCase(repository);

      await expect(useCase.remove(OWNER_ID, PROJECT_ID, OWNER_ID)).rejects.toThrow('The owner cannot be removed');
      expect(repository.removeMember).not.toHaveBeenCalled();
    });
  });
});
