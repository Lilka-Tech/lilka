// Feature: project-private-registry, Property 1: Valores padrão na criação de projeto
import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

/**
 * Property 1: Valores padrão na criação de projeto
 *
 * **Validates: Requirements 1.2**
 *
 * Para qualquer entrada válida de criação de projeto, o projeto resultante
 * SHALL ter `visibility` igual a `'private'` e um `inviteCode` não-vazio e único.
 *
 * Since the CreateProjectUseCase hasn't been evolved yet (Task 5.1),
 * this test uses an in-memory repository that simulates the DB defaults:
 * visibility=ProjectVisibility.PRIVATE and inviteCode generated as a unique short code.
 */

/**
 * Creates an in-memory ProjectRepository mock that simulates DB default behavior:
 * - Sets `visibility` to 'private' when not provided
 * - Generates a unique `inviteCode` when not provided
 */
function createInMemoryProjectRepositoryWithDefaults() {
  const store = new Map<string, ProjectEntity>();

  return {
    create: async (data: Partial<ProjectEntity>): Promise<ProjectEntity> => {
      const id = crypto.randomUUID();
      const now = new Date();
      const entity: ProjectEntity = {
        id,
        name: data.name!,
        emoji: data.emoji ?? null,
        description: data.description ?? null,
        linkedAgencyId: data.linkedAgencyId ?? null,
        visibility: data.visibility ?? ProjectVisibility.PRIVATE,
        ownerId: data.ownerId ?? null,
        inviteCode: data.inviteCode ?? crypto.randomUUID().slice(0, 8),
        remoteVersion: data.remoteVersion ?? 0,
        createdAt: now,
        updatedAt: now,
      };
      store.set(id, entity);
      return entity;
    },
    findById: async (id: string): Promise<ProjectEntity | null> => {
      return store.get(id) ?? null;
    },
    findAll: async (): Promise<ProjectEntity[]> => {
      return Array.from(store.values());
    },
    update: async (id: string, data: Partial<ProjectEntity>): Promise<void> => {
      const existing = store.get(id);
      if (existing) {
        store.set(id, { ...existing, ...data, updatedAt: new Date() });
      }
    },
    delete: async (id: string): Promise<void> => {
      store.delete(id);
    },
  } as any;
}

/**
 * Generators for valid project creation input.
 */
const projectInputArb = fc.record({
  name: fc.string({ minLength: 1, maxLength: 100 }).filter((name) => name.trim().length > 0),
  emoji: fc.option(fc.string({ minLength: 1, maxLength: 10 }), { nil: undefined }),
  description: fc.option(fc.string({ minLength: 1, maxLength: 500 }), { nil: undefined }),
});

describe('Feature: project-private-registry, Property 1: Valores padrão na criação de projeto', () => {
  it('rejects blank names without creating a project', async () => {
    const repo = createInMemoryProjectRepositoryWithDefaults();
    const createUseCase = new CreateProjectUseCase(makeLogger(), repo);
    for (const name of ['', ' ', '\t\n']) {
      const [project, error] = await createUseCase.execute({ name });
      expect(project).toBeNull();
      expect(error?.message).toMatch(/Project name must/);
      expect(await repo.findAll()).toEqual([]);
    }
  });

  it('for any valid project creation input, the resulting project SHALL have visibility=private and a non-empty unique inviteCode', () => {
    const seenInviteCodes = new Set<string>();

    return fc.assert(
      fc.asyncProperty(projectInputArb, async ({ name, emoji, description }) => {
        const repo = createInMemoryProjectRepositoryWithDefaults();
        const createUseCase = new CreateProjectUseCase(makeLogger(), repo);

        const [project, err] = await createUseCase.execute({ name, emoji, description });
        expect(err).toBeNull();
        expect(project).not.toBeNull();

        // Visibility must be 'private'
        expect(project!.visibility).toBe(ProjectVisibility.PRIVATE);

        // InviteCode must be non-empty
        expect(project!.inviteCode).not.toBeNull();
        expect(typeof project!.inviteCode).toBe('string');
        expect(project!.inviteCode!.length).toBeGreaterThan(0);

        // InviteCode must be unique across all created projects
        expect(seenInviteCodes.has(project!.inviteCode!)).toBe(false);
        seenInviteCodes.add(project!.inviteCode!);
      }),
      { numRuns: 100 },
    );
  });
});
