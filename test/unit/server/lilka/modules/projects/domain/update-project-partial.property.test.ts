import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { UpdateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/update-project.use-case';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

/**
 * Property 4: Atualização parcial preserva campos não-alterados
 *
 * **Validates: Requirements 3.1**
 *
 * For any existing project and any subset of valid fields for update (name, emoji, description),
 * after the update, the informed fields must reflect the new values, the non-informed fields
 * must remain unchanged, and updatedAt must be greater than or equal to the previous value.
 */

/**
 * Creates an in-memory ProjectRepository mock that stores entities in a Map,
 * so the round-trip (create → update → findById) works without a real database.
 */
function createInMemoryProjectRepository() {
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
 * Arbitrary: valid project name (1-100 printable characters).
 */
const projectNameArb = fc.string({ minLength: 1, maxLength: 100 }).filter((s) => s.trim().length >= 1 && s.length <= 100);

/**
 * Arbitrary: optional emoji (undefined or a short string up to 10 chars).
 */
const emojiArb = fc.option(fc.string({ minLength: 1, maxLength: 10 }), { nil: undefined });

/**
 * Arbitrary: optional description (undefined or a string up to 500 chars).
 */
const descriptionArb = fc.option(fc.string({ minLength: 1, maxLength: 500 }), { nil: undefined });

/**
 * Arbitrary: a random non-empty subset of updatable fields.
 * Returns an object with boolean flags indicating which fields to include in the update.
 * At least one field must be true.
 */
const fieldSubsetArb = fc
  .record({
    includeName: fc.boolean(),
    includeEmoji: fc.boolean(),
    includeDescription: fc.boolean(),
  })
  .filter((r) => r.includeName || r.includeEmoji || r.includeDescription);

describe('Feature: chat-projects-agency-view, Property 4: Atualização parcial preserva campos não-alterados', () => {
  it('updating a subset of fields preserves non-updated fields and reflects new values', () => {
    return fc.assert(
      fc.asyncProperty(
        // Original project data
        projectNameArb,
        emojiArb,
        descriptionArb,
        // New values for update
        projectNameArb,
        emojiArb,
        descriptionArb,
        // Which fields to include in the update
        fieldSubsetArb,
        async (origName, origEmoji, origDesc, newName, newEmoji, newDesc, subset) => {
          const repo = createInMemoryProjectRepository();
          const createUseCase = new CreateProjectUseCase(makeLogger(), repo);
          const updateUseCase = new UpdateProjectUseCase(makeLogger(), repo);

          // Create the project with original values
          const [created, createErr] = await createUseCase.execute({
            name: origName,
            emoji: origEmoji,
            description: origDesc,
          });
          expect(createErr).toBeNull();

          // Snapshot original values before update
          const originalProject = await repo.findById(created!.id);
          const origValues = {
            name: originalProject!.name,
            emoji: originalProject!.emoji,
            description: originalProject!.description,
            updatedAt: originalProject!.updatedAt,
          };

          // Build partial update payload based on the random subset
          const updatePayload: Record<string, unknown> = { id: created!.id };
          if (subset.includeName) {
            updatePayload.name = newName;
          }
          if (subset.includeEmoji) {
            updatePayload.emoji = newEmoji ?? null;
          }
          if (subset.includeDescription) {
            updatePayload.description = newDesc ?? null;
          }

          // Execute the partial update
          const updated = await updateUseCase.execute(updatePayload as any);

          // Verify updated fields have new values
          if (subset.includeName) {
            expect(updated.name).toBe(newName.trim());
          }
          if (subset.includeEmoji) {
            // Emoji is deprecated for projects: updates always normalize it to null.
            expect(updated.emoji).toBeNull();
          }
          if (subset.includeDescription) {
            expect(updated.description).toBe(newDesc ?? null);
          }

          // Verify non-updated fields remain unchanged
          if (!subset.includeName) {
            expect(updated.name).toBe(origValues.name);
          }
          if (!subset.includeEmoji) {
            expect(updated.emoji).toBe(origValues.emoji);
          }
          if (!subset.includeDescription) {
            expect(updated.description).toBe(origValues.description);
          }

          // updatedAt must be >= original
          expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(origValues.updatedAt.getTime());

          // id and createdAt must remain unchanged
          expect(updated.id).toBe(created!.id);
          expect(updated.createdAt.getTime()).toBe(created!.createdAt.getTime());
        },
      ),
      { numRuns: 100 },
    );
  });
});

it('rejects whitespace-only renames without changing persisted project fields', async () => {
  const repository = createInMemoryProjectRepository();
  const original = await repository.create({ name: 'Original', description: 'Preserved' });
  const useCase = new UpdateProjectUseCase(makeLogger(), repository as any);
  await expect(useCase.execute({ id: original.id, name: ' ', description: 'Must not save' })).rejects.toThrow('Name must be');
  expect(await repository.findById(original.id)).toMatchObject({ name: 'Original', description: 'Preserved' });
});
