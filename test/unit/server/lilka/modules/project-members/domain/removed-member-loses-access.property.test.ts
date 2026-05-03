// Feature: project-private-registry, Property 6: Membro removido perde acesso
import { describe, expect, it } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import fc from 'fast-check';
import type { ProjectMemberInfo } from '@/server/lilka/project-authorization/domain/contracts/project-member-lookup.contract';
import { ProjectAuthorizationService } from '@/server/lilka/project-authorization/domain/services/project-authorization.service';
import type { ProjectMemberEntity } from '@/server/lilka/project-members/domain/entities/project-member.entity';
import { RemoveMemberUseCase } from '@/server/lilka/project-members/domain/use-cases/remove-member.use-case';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

/**
 * Property 6: Membro removido perde acesso
 *
 * **Validates: Requirements 2.5**
 *
 * For any project and any removed member, after removal, any access attempt
 * to project resources by that ex-member SHALL be denied by the
 * ProjectAuthorizationService.
 */

/**
 * Creates an in-memory ProjectMemberRepository mock that stores entities in a Map,
 * keyed by `${projectId}:${userId}` for the unique compound index.
 */
function createInMemoryProjectMemberRepository() {
  const store = new Map<string, ProjectMemberEntity>();

  return {
    create: async (data: Partial<ProjectMemberEntity>): Promise<ProjectMemberEntity> => {
      const id = crypto.randomUUID();
      const entity: ProjectMemberEntity = {
        id,
        projectId: data.projectId!,
        userId: data.userId!,
        role: data.role ?? 'editor',
        joinedAt: new Date(),
      };
      const key = `${entity.projectId}:${entity.userId}`;
      store.set(key, entity);
      return entity;
    },
    findByProjectAndUser: async (projectId: string, userId: string): Promise<ProjectMemberEntity | null> => {
      return store.get(`${projectId}:${userId}`) ?? null;
    },
    delete: async (id: string): Promise<void> => {
      for (const [key, entity] of store.entries()) {
        if (entity.id === id) {
          store.delete(key);
          return;
        }
      }
    },
  } as any;
}

/**
 * Creates a ProjectMemberLookupContract mock that delegates to the in-memory repository.
 */
function createMemberLookupFromRepo(repo: ReturnType<typeof createInMemoryProjectMemberRepository>) {
  return {
    findMember: async (projectId: string, userId: string): Promise<ProjectMemberInfo | null> => {
      return repo.findByProjectAndUser(projectId, userId);
    },
    findMembersByProject: async (_projectId: string): Promise<ProjectMemberInfo[]> => {
      return [];
    },
  } as any;
}

describe('Feature: project-private-registry, Property 6: Membro removido perde acesso', () => {
  it('after removal, the ex-member is denied access by ProjectAuthorizationService', () => {
    fc.assert(
      fc.asyncProperty(
        fc.uuid(),
        fc.uuid(),
        fc.constantFrom('editor' as const, 'admin' as const, 'viewer' as const),
        async (projectId, userId, role) => {
          const repo = createInMemoryProjectMemberRepository();
          const memberLookup = createMemberLookupFromRepo(repo);
          const authService = new ProjectAuthorizationService(memberLookup);
          const removeUseCase = new RemoveMemberUseCase(makeLogger(), repo);

          // Pre-populate the repository with a non-owner member
          await repo.create({ projectId, userId, role });

          // Verify the member initially has access (checkPermission returns ok)
          const [memberBefore, errBefore] = await authService.checkPermission(projectId, userId, 'viewer');
          expect(errBefore).toBeNull();
          expect(memberBefore).not.toBeNull();

          // Remove the member via RemoveMemberUseCase
          const [, removeErr] = await removeUseCase.execute({ projectId, userId });
          expect(removeErr).toBeNull();

          // Verify the member no longer has access (checkPermission returns ForbiddenException)
          const [memberAfter, errAfter] = await authService.checkPermission(projectId, userId, 'viewer');
          expect(memberAfter).toBeNull();
          expect(errAfter).not.toBeNull();
          expect(errAfter).toBeInstanceOf(ForbiddenException);
        },
      ),
      { numRuns: 100 },
    );
  });
});
