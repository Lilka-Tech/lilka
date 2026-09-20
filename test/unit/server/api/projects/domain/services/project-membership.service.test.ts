import { describe, expect, it, mock } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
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

    // ROLE-09 / ROLE-10: role is re-evaluated per request (fresh resolveRole), not cached.
    // A member who is manager on the first sensitive call and is demoted to non_manager
    // before the next call SHALL be denied on that immediately following call.
    it('re-evaluates the role on each request: denies members:manage after a demotion following a first-call success', async () => {
      const findMember = mock(async () => ({ userId: MEMBER_ID, role: 'manager' }));
      const repository = {
        findById: mock(async () => project),
        findMember,
      } as any;
      const service = new ProjectMembershipService(repository);

      // First request: member is a manager -> members:manage is allowed.
      expect(await service.require(MEMBER_ID, PROJECT_ID, 'members:manage')).toEqual({ role: 'manager' });

      // Demotion happens between requests: the repository now resolves non_manager.
      findMember.mockImplementation(async () => ({ userId: MEMBER_ID, role: 'non_manager' }));

      // Next request: because the role is resolved fresh (not cached), the same call is denied.
      await expect(service.require(MEMBER_ID, PROJECT_ID, 'members:manage')).rejects.toThrow(ForbiddenException);
    });
  });
});
