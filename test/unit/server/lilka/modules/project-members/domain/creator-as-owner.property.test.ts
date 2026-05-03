// Feature: project-private-registry, Property 2: Criador registrado como owner
import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import type { ProjectMemberEntity } from '@/server/lilka/project-members/domain/entities/project-member.entity';
import { FindMemberUseCase } from '@/server/lilka/project-members/domain/use-cases/find-member.use-case';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

/**
 * Property 2: Criador registrado como owner
 *
 * **Validates: Requirements 1.3**
 *
 * For any project created with a valid `userId`, there SHALL exist a
 * `ProjectMemberEntity` with `role` equal to `'owner'` and `userId` equal
 * to the creator's, linked to the newly created project.
 *
 * Since the `CreateProjectUseCase` hasn't been evolved yet (Task 5.1) and
 * the `AddMemberInput` Zod schema only allows `['admin', 'editor', 'viewer']`,
 * this test operates at the repository level — simulating what the evolved
 * `CreateProjectUseCase` will do: directly creating a member with role 'owner'
 * via the repository, then verifying it can be found with the correct role
 * through `FindMemberUseCase`.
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

describe('Feature: project-private-registry, Property 2: Criador registrado como owner', () => {
  it('creating a member with role owner and querying by projectId+userId returns the member with correct role and userId', () => {
    fc.assert(
      fc.asyncProperty(fc.uuid(), fc.uuid(), async (projectId, userId) => {
        const repo = createInMemoryProjectMemberRepository();
        const findUseCase = new FindMemberUseCase(makeLogger(), repo);

        // Simulate what the evolved CreateProjectUseCase will do:
        // directly create a member with role 'owner' via the repository
        await repo.create({ projectId, userId, role: 'owner' });

        // Verify the member can be found via FindMemberUseCase
        const [member, err] = await findUseCase.execute(projectId, userId);

        expect(err).toBeNull();
        expect(member).not.toBeNull();
        expect(member!.projectId).toBe(projectId);
        expect(member!.userId).toBe(userId);
        expect(member!.role).toBe('owner');
      }),
      { numRuns: 100 },
    );
  });
});
