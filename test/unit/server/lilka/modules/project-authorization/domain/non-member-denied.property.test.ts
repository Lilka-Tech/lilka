// Feature: project-private-registry, Property 7: Não-membro recebe acesso negado

import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import { ForbiddenException } from '@nestjs/common';
import { ProjectMemberLookupContract } from '@/server/lilka/project-authorization/domain/contracts/project-member-lookup.contract';
import { ProjectAuthorizationService } from '@/server/lilka/project-authorization/domain/services/project-authorization.service';
import type { MemberRole } from '@/server/lilka/project-authorization/domain/types/member-role.type';

/**
 * Property 7: Não-membro recebe acesso negado
 *
 * **Validates: Requirements 3.6, 9.4**
 *
 * For any user who is not a member of a project, any attempt to access
 * resources of that project SHALL result in an access denied error,
 * without revealing the existence of the resource.
 */

function createNonMemberLookup(): ProjectMemberLookupContract {
  return {
    findMember: async (_projectId: string, _userId: string) => null,
    findMembersByProject: async (_projectId: string) => [],
  } as ProjectMemberLookupContract;
}

describe('Feature: project-private-registry, Property 7: Não-membro recebe acesso negado', () => {
  it('non-member always receives ForbiddenException for any role requirement', () => {
    fc.assert(
      fc.asyncProperty(
        fc.record({
          projectId: fc.uuid(),
          userId: fc.uuid(),
          requiredRole: fc.constantFrom<MemberRole>('viewer', 'editor', 'admin', 'owner'),
        }),
        async ({ projectId, userId, requiredRole }) => {
          const service = new ProjectAuthorizationService(createNonMemberLookup());

          const [result, error] = await service.checkPermission(projectId, userId, requiredRole);

          // Non-member must always be denied
          expect(result).toBeNull();
          expect(error).toBeInstanceOf(ForbiddenException);

          // Error message must not reveal resource existence (generic message)
          const message = (error as ForbiddenException).message;
          expect(message).not.toContain(projectId);
          expect(message).not.toContain(userId);
        },
      ),
      { numRuns: 100 },
    );
  });
});
