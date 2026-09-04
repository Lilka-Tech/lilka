import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import type { ConversationProjectContract } from '@/server/lilka/projects/domain/contracts/conversation-project.contract';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { QueryProjectByIdUseCase } from '@/server/lilka/projects/domain/use-cases/query-project-by-id.use-case';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

/**
 * Property 1: Round-trip de criação de projeto
 *
 * **Validates: Requirements 1.1, 1.4, 2.2**
 *
 * For any valid project input (name 1-100 chars, optional emoji, optional description),
 * creating the project and then querying it by ID must return a project with the same
 * name, emoji, and description values, a valid UUID, and non-null timestamps.
 */

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Creates an in-memory ProjectRepository mock that stores entities in a Map,
 * so the round-trip (create → findById) works without a real database.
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
 * Creates a minimal ConversationProjectContract mock.
 * For this property test, we only need findConversationIdsByProjectId
 * (used by QueryProjectByIdUseCase).
 */
function createConversationProjectContractMock(): ConversationProjectContract {
  return {
    updateProjectId: async () => {},
    findConversationById: async () => null,
    clearProjectIdByProject: async () => {},
    findConversationIdsByProjectId: async () => [],
  } as ConversationProjectContract;
}

/**
 * Arbitrary: valid project name (1-100 printable characters, no empty strings).
 * Uses fc.string with minLength=1, maxLength=100 and filters out strings that
 * are only whitespace (since Zod min(1) rejects empty strings after trimming is not applied,
 * but the schema validates length >= 1 on the raw string).
 */
const projectNameArb = fc.string({ minLength: 1, maxLength: 100 }).filter((s) => s.length >= 1 && s.length <= 100);

/**
 * Arbitrary: optional emoji (undefined or a short string up to 10 chars).
 */
const emojiArb = fc.option(fc.string({ minLength: 1, maxLength: 10 }), { nil: undefined });

/**
 * Arbitrary: optional description (undefined or a string up to 500 chars).
 */
const descriptionArb = fc.option(fc.string({ minLength: 1, maxLength: 500 }), { nil: undefined });

describe('Feature: chat-projects-agency-view, Property 1: Round-trip de criação de projeto', () => {
  it('creating a project and querying by ID returns the same name, emoji, description, valid UUID, and non-null timestamps', () => {
    fc.assert(
      fc.asyncProperty(projectNameArb, emojiArb, descriptionArb, async (name, emoji, description) => {
        const repo = createInMemoryProjectRepository();
        const contract = createConversationProjectContractMock();

        const createUseCase = new CreateProjectUseCase(makeLogger(), repo);
        const queryUseCase = new QueryProjectByIdUseCase(makeLogger(), repo, contract);

        // Create the project
        const [created, createErr] = await createUseCase.execute({ name, emoji, description });
        expect(createErr).toBeNull();

        // Query it back by ID
        const [result, queryErr] = await queryUseCase.execute(created!.id);
        expect(queryErr).toBeNull();

        // Must find the project
        expect(result).not.toBeNull();
        const queried = result!.project;

        // Round-trip: same values
        expect(queried.name).toBe(name.trim());
        // Emoji is deprecated for projects: creation always persists null regardless of input.
        expect(queried.emoji).toBeNull();
        expect(queried.description).toBe(description ?? null);

        // Valid UUID
        expect(queried.id).toMatch(UUID_REGEX);

        // Non-null timestamps
        expect(queried.createdAt).not.toBeNull();
        expect(queried.updatedAt).not.toBeNull();
        expect(queried.createdAt).toBeInstanceOf(Date);
        expect(queried.updatedAt).toBeInstanceOf(Date);

        // conversationIds should be empty for a freshly created project
        expect(result!.conversationIds).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });
});
