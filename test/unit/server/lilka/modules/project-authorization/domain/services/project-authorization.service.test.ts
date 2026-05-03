import { describe, expect, it } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import type { ProjectMemberInfo } from '@/server/lilka/project-authorization/domain/contracts/project-member-lookup.contract';
import { ProjectMemberLookupContract } from '@/server/lilka/project-authorization/domain/contracts/project-member-lookup.contract';
import { ProjectAuthorizationService } from '@/server/lilka/project-authorization/domain/services/project-authorization.service';
import type { MemberRole } from '@/server/lilka/project-authorization/domain/types/member-role.type';

function createMockLookup(members: ProjectMemberInfo[]): ProjectMemberLookupContract {
  return {
    findMember: async (projectId: string, userId: string) =>
      members.find((m) => m.projectId === projectId && m.userId === userId) ?? null,
    findMembersByProject: async (projectId: string) => members.filter((m) => m.projectId === projectId),
  } as ProjectMemberLookupContract;
}

function makeMember(overrides: Partial<ProjectMemberInfo> = {}): ProjectMemberInfo {
  return {
    id: 'member-1',
    projectId: 'project-1',
    userId: 'user-1',
    role: 'editor',
    joinedAt: new Date(),
    ...overrides,
  };
}

describe('ProjectAuthorizationService', () => {
  describe('checkPermission', () => {
    it('returns member info when role meets the required level', async () => {
      const member = makeMember({ role: 'admin' });
      const service = new ProjectAuthorizationService(createMockLookup([member]));

      const [result, error] = await service.checkPermission('project-1', 'user-1', 'editor');

      expect(error).toBeNull();
      expect(result).toEqual(member);
    });

    it('returns member info when role exactly matches the required level', async () => {
      const member = makeMember({ role: 'editor' });
      const service = new ProjectAuthorizationService(createMockLookup([member]));

      const [result, error] = await service.checkPermission('project-1', 'user-1', 'editor');

      expect(error).toBeNull();
      expect(result).toEqual(member);
    });

    it('returns ForbiddenException when role is below the required level', async () => {
      const member = makeMember({ role: 'viewer' });
      const service = new ProjectAuthorizationService(createMockLookup([member]));

      const [result, error] = await service.checkPermission('project-1', 'user-1', 'editor');

      expect(result).toBeNull();
      expect(error).toBeInstanceOf(ForbiddenException);
    });

    it('returns ForbiddenException when member is not found', async () => {
      const service = new ProjectAuthorizationService(createMockLookup([]));

      const [result, error] = await service.checkPermission('project-1', 'user-1', 'viewer');

      expect(result).toBeNull();
      expect(error).toBeInstanceOf(ForbiddenException);
    });

    it('owner has access to all roles', async () => {
      const member = makeMember({ role: 'owner' });
      const service = new ProjectAuthorizationService(createMockLookup([member]));

      const roles: MemberRole[] = ['viewer', 'editor', 'admin', 'owner'];
      for (const role of roles) {
        const [result, error] = await service.checkPermission('project-1', 'user-1', role);
        expect(error).toBeNull();
        expect(result).toEqual(member);
      }
    });

    it('viewer only has access to viewer role', async () => {
      const member = makeMember({ role: 'viewer' });
      const service = new ProjectAuthorizationService(createMockLookup([member]));

      const [okResult, okError] = await service.checkPermission('project-1', 'user-1', 'viewer');
      expect(okError).toBeNull();
      expect(okResult).toEqual(member);

      const higherRoles: MemberRole[] = ['editor', 'admin', 'owner'];
      for (const role of higherRoles) {
        const [result, error] = await service.checkPermission('project-1', 'user-1', role);
        expect(result).toBeNull();
        expect(error).toBeInstanceOf(ForbiddenException);
      }
    });
  });

  describe('requireRole', () => {
    it('resolves when role meets the required level', async () => {
      const member = makeMember({ role: 'admin' });
      const service = new ProjectAuthorizationService(createMockLookup([member]));

      await expect(service.requireRole('project-1', 'user-1', 'editor')).resolves.toBeUndefined();
    });

    it('throws ForbiddenException when role is below the required level', async () => {
      const member = makeMember({ role: 'viewer' });
      const service = new ProjectAuthorizationService(createMockLookup([member]));

      await expect(service.requireRole('project-1', 'user-1', 'admin')).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('throws ForbiddenException when member is not found', async () => {
      const service = new ProjectAuthorizationService(createMockLookup([]));

      await expect(service.requireRole('project-1', 'user-1', 'viewer')).rejects.toBeInstanceOf(ForbiddenException);
    });
  });
});
