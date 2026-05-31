import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import type { ConversationProjectContract } from '@/server/lilka/projects/domain/contracts/conversation-project.contract';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { AddConversationToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/add-conversation-to-project.use-case';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { RemoveConversationFromProjectUseCase } from '@/server/lilka/projects/domain/use-cases/remove-conversation-from-project.use-case';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

/**
 * Property 6: Round-trip de associação conversa-projeto
 *
 * **Validates: Requirements 5.1, 5.2, 11.2, 11.3**
 *
 * For any conversation and any project, adding the conversation to the project
 * and then removing it must result in projectId equal to null on the conversation.
 * After the addition, projectId must equal the project's ID.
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
const projectNameArb = fc.string({ minLength: 1, maxLength: 100 }).filter((s) => s.length >= 1 && s.length <= 100);

describe('Feature: chat-projects-agency-view, Property 6: Round-trip de associação conversa-projeto', () => {
  it('adding a conversation to a project sets projectId, then removing it sets projectId to null', () => {
    fc.assert(
      fc.asyncProperty(projectNameArb, async (name) => {
        const repo = createInMemoryProjectRepository();

        // Create the project
        const createUseCase = new CreateProjectUseCase(makeLogger(), repo);
        const [project, createErr] = await createUseCase.execute({ name });
        expect(createErr).toBeNull();

        // Generate a single conversation with no project association
        const conversationId = crypto.randomUUID();
        const conversations: InMemoryConversation[] = [{ id: conversationId, projectId: null }];
        const { contract, getConversation } = createInMemoryConversationProjectContract(conversations);

        // Add conversation to project
        const addUseCase = new AddConversationToProjectUseCase(makeLogger(), repo, contract);
        await addUseCase.execute({ projectId: project!.id, conversationId });

        // Verify: conversation now has projectId equal to the project's ID
        const afterAdd = getConversation(conversationId);
        expect(afterAdd).toBeDefined();
        expect(afterAdd!.projectId).toBe(project!.id);

        // Remove conversation from project
        const removeUseCase = new RemoveConversationFromProjectUseCase(makeLogger(), repo, contract);
        await removeUseCase.execute({ projectId: project!.id, conversationId });

        // Verify: conversation now has projectId equal to null
        const afterRemove = getConversation(conversationId);
        expect(afterRemove).toBeDefined();
        expect(afterRemove!.projectId).toBeNull();
      }),
      { numRuns: 100 },
    );
  });
});
