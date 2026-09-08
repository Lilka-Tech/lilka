import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { QueryProjectsUseCase } from '@/server/lilka/projects/domain/use-cases/query-projects.use-case';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

/**
 * Property 3: Invariante de ordenação da lista de projetos
 *
 * **Validates: Requirements 2.1**
 *
 * For any set of projects with distinct update timestamps, querying the
 * project list must return items ordered by `updatedAt` descending — i.e.,
 * for every consecutive pair (i, i+1) in the list,
 * `updatedAt[i] >= updatedAt[i+1]`.
 */

/**
 * Creates an in-memory ProjectRepository mock that stores entities in a Map.
 * The `findAll()` method sorts by `updatedAt DESC` to match the real
 * repository behavior.
 */
function createInMemoryProjectRepository() {
  const store = new Map<string, ProjectEntity>();

  return {
    store,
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
        inviteCode: data.inviteCode ?? null,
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
      return Array.from(store.values()).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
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
 * Arbitrary: valid project name (1-100 printable characters).
 */
const projectNameArb = fc.string({ minLength: 1, maxLength: 100 }).filter((s) => s.trim().length > 0);

/**
 * Arbitrary: a list of 2-10 distinct project names.
 * We use `fc.uniqueArray` to ensure each project has a unique name,
 * making the test output easier to debug.
 */
const projectNamesArb = fc.uniqueArray(projectNameArb, {
  minLength: 2,
  maxLength: 10,
  selector: (name) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase(),
});

/**
 * Helper: sleep for a given number of milliseconds.
 * Used to ensure distinct `updatedAt` timestamps between project creations.
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Feature: chat-projects-agency-view, Property 3: Invariante de ordenação da lista de projetos', () => {
  it('querying projects returns them ordered by updatedAt descending', () => {
    return fc.assert(
      fc.asyncProperty(projectNamesArb, async (names) => {
        const repo = createInMemoryProjectRepository();
        const createUseCase = new CreateProjectUseCase(makeLogger(), repo);
        const queryUseCase = new QueryProjectsUseCase(makeLogger(), repo, { execute: async () => null } as any);

        // Create projects with distinct timestamps by adding a small delay
        for (let i = 0; i < names.length; i++) {
          await createUseCase.execute({ name: names[i] });
          // Ensure distinct timestamps: bump time by 1ms between creations
          if (i < names.length - 1) {
            await sleep(1);
          }
        }

        // Query all projects
        const projects = await queryUseCase.execute();

        // Must return the same number of projects
        expect(projects.length).toBe(names.length);

        // Verify ordering: for every consecutive pair, updatedAt[i] >= updatedAt[i+1]
        for (let i = 0; i < projects.length - 1; i++) {
          expect(projects[i].updatedAt.getTime()).toBeGreaterThanOrEqual(projects[i + 1].updatedAt.getTime());
        }
      }),
      { numRuns: 100 },
    );
  });
});
