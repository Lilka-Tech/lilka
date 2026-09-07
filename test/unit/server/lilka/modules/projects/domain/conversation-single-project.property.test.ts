import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import type { ConversationProjectContract } from '@/server/lilka/projects/domain/contracts/conversation-project.contract';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { AddConversationToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/add-conversation-to-project.use-case';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

/**
 * Property 7: Conversa pertence a no máximo um projeto
 *
 * **Validates: Requirements 5.3, 5.4**
 *
 * For any two projects A and B and any conversation, if the conversation is added
 * to project A and then to project B, then the conversation must have projectId
 * equal to B's ID, and the conversation must not appear in project A's conversation list.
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
 * conversation-project associations.
 */
function createInMemoryConversationProjectContract(conversations: InMemoryConversation[]): {
  contract: ConversationProjectContract;
  getConversation: (id: string) => InMemoryConversation | undefined;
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
    getConversation: (id: string) => store.get(id),
  };
}

/**
 * Arbitrary: valid project name (1-100 printable characters).
 */
const projectNameArb = fc.string({ minLength: 1, maxLength: 100 }).filter((s) => s.trim().length > 0);

describe('Feature: chat-projects-agency-view, Property 7: Conversa pertence a no máximo um projeto', () => {
  it('adding a conversation to project A then to project B results in projectId = B and conversation not in A', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(projectNameArb, { minLength: 2, maxLength: 2, selector: (name) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase() }),
        async ([nameA, nameB]) => {
          const repo = createInMemoryProjectRepository();

          // Create two distinct projects
          const createUseCase = new CreateProjectUseCase(makeLogger(), repo);
          const [projectA, errA] = await createUseCase.execute({ name: nameA });
          expect(errA).toBeNull();
          const [projectB, errB] = await createUseCase.execute({ name: nameB });
          expect(errB).toBeNull();

          // Generate a single conversation with no project association
          const conversationId = crypto.randomUUID();
          const conversations: InMemoryConversation[] = [{ id: conversationId, projectId: null }];
          const { contract, getConversation } = createInMemoryConversationProjectContract(conversations);

          const addUseCase = new AddConversationToProjectUseCase(makeLogger(), repo, contract);

          // Add conversation to project A
          await addUseCase.execute({ projectId: projectA!.id, conversationId });

          // Verify: conversation belongs to project A
          const afterAddA = getConversation(conversationId);
          expect(afterAddA).toBeDefined();
          expect(afterAddA!.projectId).toBe(projectA!.id);

          // Add conversation to project B (should move it from A to B)
          await addUseCase.execute({ projectId: projectB!.id, conversationId });

          // Verify: conversation now has projectId equal to B's ID
          const afterAddB = getConversation(conversationId);
          expect(afterAddB).toBeDefined();
          expect(afterAddB!.projectId).toBe(projectB!.id);

          // Verify: conversation does NOT appear in project A's conversation list
          const projectAConversations = await contract.findConversationIdsByProjectId(projectA!.id);
          expect(projectAConversations).not.toContain(conversationId);

          // Verify: conversation DOES appear in project B's conversation list
          const projectBConversations = await contract.findConversationIdsByProjectId(projectB!.id);
          expect(projectBConversations).toContain(conversationId);
        },
      ),
      { numRuns: 100 },
    );
  });
});
