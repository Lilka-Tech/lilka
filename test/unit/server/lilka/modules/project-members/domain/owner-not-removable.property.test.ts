// Feature: project-private-registry, Property 5: Owner não pode ser removido
import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import type { ProjectMemberEntity } from '@/server/lilka/project-members/domain/entities/project-member.entity';
import { FindMemberUseCase } from '@/server/lilka/project-members/domain/use-cases/find-member.use-case';
import { RemoveMemberUseCase } from '@/server/lilka/project-members/domain/use-cases/remove-member.use-case';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

/**
 * Property 5: Owner não pode ser removido
 *
 * **Validates: Requirements 2.4**
 *
 * For any project and any attempt to remove the member with `role` equal to
 * `'owner'`, the operation SHALL be rejected with an error, and the member
 * SHALL remain in the project.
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

describe('Feature: project-private-registry, Property 5: Owner não pode ser removido', () => {
  it('attempting to remove an owner member is rejected and the member remains in the project', () => {
    fc.assert(
      fc.asyncProperty(fc.uuid(), fc.uuid(), async (projectId, userId) => {
        const repo = createInMemoryProjectMemberRepository();
        const removeUseCase = new RemoveMemberUseCase(makeLogger(), repo);
        const findUseCase = new FindMemberUseCase(makeLogger(), repo);

        // Pre-populate the repository with an owner member
        await repo.create({ projectId, userId, role: 'owner' });

        // Attempt to remove the owner
        const [result, err] = await removeUseCase.execute({ projectId, userId });

        // The operation SHALL be rejected with an error
        expect(result).toBeNull();
        expect(err).not.toBeNull();
        expect(err!.message).toBe('Não é possível remover o owner do projeto');

        // The member SHALL remain in the project
        const [member, findErr] = await findUseCase.execute(projectId, userId);

        expect(findErr).toBeNull();
        expect(member).not.toBeNull();
        expect(member!.projectId).toBe(projectId);
        expect(member!.userId).toBe(userId);
        expect(member!.role).toBe('owner');
      }),
      { numRuns: 100 },
    );
  });
});
