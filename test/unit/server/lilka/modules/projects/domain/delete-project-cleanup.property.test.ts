import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import type { ConversationProjectContract } from '@/server/lilka/projects/domain/contracts/conversation-project.contract';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { DeleteProjectUseCase } from '@/server/lilka/projects/domain/use-cases/delete-project.use-case';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

/**
 * Property 5: Exclusão de projeto limpa associações de conversas
 *
 * **Validates: Requirements 4.1, 11.4**
 *
 * For any project with N associated conversations (N >= 0), after deleting the project,
 * all N conversations must have projectId equal to null, and the conversations themselves
 * must not be deleted.
 */

/**
 * Creates an in-memory ProjectRepository mock that stores entities in a Map.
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
 * Represents a conversation tracked by the in-memory contract.
 */
interface InMemoryConversation {
  id: string;
  projectId: string | null;
}

/**
 * Creates an in-memory ConversationProjectContract mock that tracks
 * conversation-project associations. This allows us to verify that
 * after project deletion, all conversations have projectId set to null
 * and the conversations themselves still exist.
 */
function createInMemoryConversationProjectContract(conversations: InMemoryConversation[]): {
  contract: ConversationProjectContract;
  getConversations: () => InMemoryConversation[];
} {
  const store = new Map<string, InMemoryConversation>();
  for (const conv of conversations) {
    store.set(conv.id, { ...conv });
  }

  const contract: ConversationProjectContract = {
    updateProjectId: async (conversationId: string, projectId: string | null): Promise<void> => {
      const conv = store.get(conversationId);
      if (conv) {
        conv.projectId = projectId;
      }
    },
    findConversationById: async (conversationId: string) => {
      const conv = store.get(conversationId);
      return conv ? { id: conv.id, projectId: conv.projectId } : null;
    },
    clearProjectIdByProject: async (projectId: string): Promise<void> => {
      for (const conv of store.values()) {
        if (conv.projectId === projectId) {
          conv.projectId = null;
        }
      }
    },
    findConversationIdsByProjectId: async (projectId: string): Promise<string[]> => {
      return Array.from(store.values())
        .filter((c) => c.projectId === projectId)
        .map((c) => c.id);
    },
  } as ConversationProjectContract;

  return {
    contract,
    getConversations: () => Array.from(store.values()),
  };
}

/**
 * Arbitrary: valid project name (1-100 printable characters).
 */
const projectNameArb = fc.string({ minLength: 1, maxLength: 100 }).filter((s) => s.trim().length >= 1 && s.length <= 100);

/**
 * Arbitrary: number of conversations to associate (0 to 20).
 */
const conversationCountArb = fc.integer({ min: 0, max: 20 });

describe('Feature: chat-projects-agency-view, Property 5: Exclusão de projeto limpa associações de conversas', () => {
  it('after deleting a project, all associated conversations have projectId null and are not deleted', async () => {
    await fc.assert(
      fc.asyncProperty(projectNameArb, conversationCountArb, async (name, convCount) => {
        const repo = createInMemoryProjectRepository();

        // Create the project
        const createUseCase = new CreateProjectUseCase(makeLogger(), repo);
        const [project, createErr] = await createUseCase.execute({ name });
        expect(createErr).toBeNull();

        // Generate N conversations associated to this project
        const conversations: InMemoryConversation[] = Array.from({ length: convCount }, () => ({
          id: crypto.randomUUID(),
          projectId: project!.id,
        }));

        const { contract, getConversations } = createInMemoryConversationProjectContract(conversations);

        // Delete the project
        const manager = {
          connection: { entityMetadatas: [] },
          query: async (sql: string, args: string[]) => {
            if (sql.startsWith('UPDATE conversation_entity')) await contract.clearProjectIdByProject(args[0]);
            return [];
          },
          getRepository: () => ({ delete: (id: string) => repo.delete(id) }),
        };
        const dataSource = { transaction: (work: (value: typeof manager) => Promise<void>) => work(manager) };
        const deleteUseCase = new DeleteProjectUseCase(makeLogger(), repo, dataSource as never);
        await deleteUseCase.execute(project!.id);

        // Verify: project no longer exists
        const deletedProject = await repo.findById(project!.id);
        expect(deletedProject).toBeNull();

        // Verify: all conversations still exist and have projectId === null
        const allConversations = getConversations();
        expect(allConversations).toHaveLength(convCount);

        for (const conv of allConversations) {
          expect(conv.projectId).toBeNull();
        }
      }),
      { numRuns: 100 },
    );
  });
});
