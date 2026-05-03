// Feature: project-private-registry, Property 4: Matriz de autorização RBAC

import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import { ForbiddenException } from '@nestjs/common';
import type { ProjectMemberInfo } from '@/server/lilka/project-authorization/domain/contracts/project-member-lookup.contract';
import { ProjectMemberLookupContract } from '@/server/lilka/project-authorization/domain/contracts/project-member-lookup.contract';
import { ProjectAuthorizationService } from '@/server/lilka/project-authorization/domain/services/project-authorization.service';
import type { MemberRole } from '@/server/lilka/project-authorization/domain/types/member-role.type';

/**
 * Property 4: Matriz de autorização RBAC
 *
 * **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5**
 *
 * For any tuple (projectId, userId, memberRole, operation), the authorization decision
 * from ProjectAuthorizationService SHALL match the defined permission matrix:
 * - viewer: read only
 * - editor: read + write assets/documents (no member management)
 * - admin: everything except delete project and transfer ownership
 * - owner: all operations
 */

const ROLE_HIERARCHY: Record<MemberRole, number> = {
  viewer: 0,
  editor: 1,
  admin: 2,
  owner: 3,
};

type Operation =
  | 'read'
  | 'write_assets'
  | 'write_documents'
  | 'manage_members'
  | 'manage_settings'
  | 'delete_project'
  | 'transfer_ownership';

const OPERATION_REQUIRED_ROLE: Record<Operation, MemberRole> = {
  read: 'viewer',
  write_assets: 'editor',
  write_documents: 'editor',
  manage_members: 'admin',
  manage_settings: 'admin',
  delete_project: 'owner',
  transfer_ownership: 'owner',
};

const ALL_OPERATIONS: Operation[] = [
  'read',
  'write_assets',
  'write_documents',
  'manage_members',
  'manage_settings',
  'delete_project',
  'transfer_ownership',
];

function createMockLookup(member: ProjectMemberInfo): ProjectMemberLookupContract {
  return {
    findMember: async (projectId: string, userId: string) =>
      member.projectId === projectId && member.userId === userId ? member : null,
    findMembersByProject: async (projectId: string) => (member.projectId === projectId ? [member] : []),
  } as ProjectMemberLookupContract;
}

describe('Feature: project-private-registry, Property 4: Matriz de autorização RBAC', () => {
  it('authorization decision matches the RBAC permission matrix for any (role, operation) tuple', () => {
    const roleArb = fc.constantFrom<MemberRole>('viewer', 'editor', 'admin', 'owner');
    const operationArb = fc.constantFrom<Operation>(...ALL_OPERATIONS);

    fc.assert(
      fc.asyncProperty(roleArb, operationArb, async (memberRole, operation) => {
        const projectId = 'project-1';
        const userId = 'user-1';

        const member: ProjectMemberInfo = {
          id: 'member-1',
          projectId,
          userId,
          role: memberRole,
          joinedAt: new Date(),
        };

        const service = new ProjectAuthorizationService(createMockLookup(member));

        const requiredRole = OPERATION_REQUIRED_ROLE[operation];
        const [result, error] = await service.checkPermission(projectId, userId, requiredRole);

        const expectedAllowed = ROLE_HIERARCHY[memberRole] >= ROLE_HIERARCHY[requiredRole];

        if (expectedAllowed) {
          expect(error).toBeNull();
          expect(result).not.toBeNull();
          expect(result!.role).toBe(memberRole);
          expect(result!.userId).toBe(userId);
        } else {
          expect(result).toBeNull();
          expect(error).toBeInstanceOf(ForbiddenException);
        }
      }),
      { numRuns: 100 },
    );
  });
});
