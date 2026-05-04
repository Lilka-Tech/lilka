// Feature: project-private-registry, Property 8: Rejeição de membro duplicado
import { describe, expect, it } from 'bun:test';
import { ConflictException } from '@nestjs/common';
import fc from 'fast-check';
import type { ProjectMemberEntity } from '@/server/lilka/project-members/domain/entities/project-member.entity';
import { AddMemberUseCase } from '@/server/lilka/project-members/domain/use-cases/add-member.use-case';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

/**
 * Property 8: Rejeição de membro duplicado
 *
 * **Validates: Requirements 2.7**
 *
 * For any project and any user who is already a member, an attempt to join
 * (via invite or direct addition) SHALL be rejected with a descriptive error,
 * and the member count SHALL remain unchanged.
 */

/**
 * Creates an in-memory ProjectMemberRepository mock that stores entities in a Map,
 * keyed by `${projectId}:${userId}` for the unique compound index.
 * Exposes `storeSize` to allow verifying member count remains unchanged.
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
    get storeSize(): number {
      return store.size;
    },
  } as any;
}

describe('Feature: project-private-registry, Property 8: Rejeição de membro duplicado', () => {
  it('adding a member that already exists is rejected with ConflictException and member count stays the same', () => {
    fc.assert(
      fc.asyncProperty(fc.uuid(), fc.uuid(), async (projectId, userId) => {
        const repo = createInMemoryProjectMemberRepository();
        const addUseCase = new AddMemberUseCase(makeLogger(), repo);

        // First addition — should succeed
        const [member, addErr] = await addUseCase.execute({ projectId, userId, role: 'editor' as const });
        expect(addErr).toBeNull();
        expect(member).not.toBeNull();

        const countAfterFirst = repo.storeSize;
        expect(countAfterFirst).toBe(1);

        // Second addition of the same (projectId, userId) — should be rejected
        const [duplicate, dupErr] = await addUseCase.execute({ projectId, userId, role: 'editor' as const });

        // SHALL be rejected with a descriptive error
        expect(duplicate).toBeNull();
        expect(dupErr).not.toBeNull();
        expect(dupErr).toBeInstanceOf(ConflictException);

        // Member count SHALL remain unchanged
        expect(repo.storeSize).toBe(countAfterFirst);
      }),
      { numRuns: 100 },
    );
  });
});
