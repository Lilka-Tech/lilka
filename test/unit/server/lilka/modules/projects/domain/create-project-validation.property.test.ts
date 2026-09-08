import { describe, expect, it } from 'bun:test';
import { BadRequestException } from '@nestjs/common';
import fc from 'fast-check';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

/**
 * Property 2: Rejeição de nomes longos
 *
 * **Validates: Requirements 1.3**
 *
 * For any string with more than 100 characters, project creation must be
 * rejected with a validation error (BadRequestException), and no project
 * should be persisted.
 */

/**
 * Creates an in-memory ProjectRepository mock that stores entities in a Map.
 * Exposes a `size` getter so we can assert nothing was persisted.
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
 * Arbitrary: project name with more than 100 characters.
 * Generates strings with length between 101 and 300.
 */
const longNameArb = fc.string({ minLength: 101, maxLength: 300 });

describe('Feature: chat-projects-agency-view, Property 2: Rejeição de nomes longos', () => {
  it('creating a project with a name longer than 100 characters throws BadRequestException and persists nothing', () => {
    return fc.assert(
      fc.asyncProperty(longNameArb, async (longName) => {
        const repo = createInMemoryProjectRepository();
        const createUseCase = new CreateProjectUseCase(makeLogger(), repo);

        const initialSize = repo.store.size;

        // Attempting to create a project with a long name must return an error in the Result tuple
        const [value, error] = await createUseCase.execute({ name: longName });
        expect(value).toBeNull();
        expect(error).toBeInstanceOf(BadRequestException);

        // No project should have been persisted
        expect(repo.store.size).toBe(initialSize);
      }),
      { numRuns: 100 },
    );
  });
});
