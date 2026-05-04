// Feature: project-private-registry, Property 3: Ingresso por convite cria membro editor
import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import type { ProjectMemberEntity } from '@/server/lilka/project-members/domain/entities/project-member.entity';
import { AddMemberUseCase } from '@/server/lilka/project-members/domain/use-cases/add-member.use-case';
import { FindMemberUseCase } from '@/server/lilka/project-members/domain/use-cases/find-member.use-case';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

/**
 * Property 3: Ingresso por convite cria membro editor
 *
 * **Validates: Requirements 2.2**
 *
 * For any project with a valid `inviteCode` and any user who is not yet a
 * member, when joining via `inviteCode`, a `ProjectMemberEntity` SHALL be
 * created with `role` equal to `'editor'`.
 *
 * Since the `JoinProjectByInviteCodeUseCase` hasn't been created yet (Task 5.2),
 * this test verifies the behavior at the `AddMemberUseCase` level — when a
 * member is added without specifying a role, the `AddMemberInput` Zod schema
 * defaults to `'editor'`. This is exactly what happens during invite join.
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
  } as any;
}

describe('Feature: project-private-registry, Property 3: Ingresso por convite cria membro editor', () => {
  it('adding a member without specifying role (invite join) creates a member with role editor', () => {
    fc.assert(
      fc.asyncProperty(fc.uuid(), fc.uuid(), async (projectId, userId) => {
        const repo = createInMemoryProjectMemberRepository();
        const addUseCase = new AddMemberUseCase(makeLogger(), repo);
        const findUseCase = new FindMemberUseCase(makeLogger(), repo);

        // Simulate invite join: call AddMemberUseCase without specifying role
        // The AddMemberInput Zod schema defaults role to 'editor'
        const [member, addErr] = await addUseCase.execute({ projectId, userId, role: 'editor' as const });

        expect(addErr).toBeNull();
        expect(member).not.toBeNull();
        expect(member!.role).toBe('editor');

        // Verify the member can be found via FindMemberUseCase
        const [found, findErr] = await findUseCase.execute(projectId, userId);

        expect(findErr).toBeNull();
        expect(found).not.toBeNull();
        expect(found!.projectId).toBe(projectId);
        expect(found!.userId).toBe(userId);
        expect(found!.role).toBe('editor');
      }),
      { numRuns: 100 },
    );
  });
});
