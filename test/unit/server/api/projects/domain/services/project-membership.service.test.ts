import { describe, expect, it, mock } from 'bun:test';
import { ProjectMembershipService } from '@/server/api/projects/domain/services/project-membership.service';

const OWNER_ID = 'owner-uuid';
const MEMBER_ID = 'member-uuid';
const PROJECT_ID = 'project-uuid';
const project = { id: PROJECT_ID, ownerId: OWNER_ID };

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
  });
});
