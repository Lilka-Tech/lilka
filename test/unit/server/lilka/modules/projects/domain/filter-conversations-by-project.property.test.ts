import { describe, expect, it } from 'bun:test';
import type { UUID } from 'node:crypto';
import fc from 'fast-check';
import type { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { QueryConversationsUseCase } from '@/server/lilka/conversations/domain/use-cases/query-conversations.use-case';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

/**
 * Property 11: Filtragem de conversas por projectId
 *
 * **Validates: Requirements 7.3**
 *
 * For any set of conversations with varied projectIds and any target projectId,
 * filtering by that projectId must return exactly the conversations whose projectId
 * equals the target, with no omissions and no spurious inclusions.
 */

/**
 * Represents a minimal conversation for the in-memory repository.
 */
interface InMemoryConversation {
  id: string;
  title: string;
  kind: ConversationKind;
  surface: ConversationSurface;
  targetId: string;
  messages: never[];
  pinned: boolean;
  projectId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Creates an in-memory ConversationRepository mock that supports
 * the `findAll(options?: { projectId?: string })` signature used by
 * QueryConversationsUseCase.
 */
function createInMemoryConversationRepository(conversations: InMemoryConversation[]) {
  return {
    findAll: async (options?: { projectId?: string }): Promise<ConversationEntity[]> => {
      if (options?.projectId) {
        return conversations.filter((c) => c.projectId === options.projectId) as unknown as ConversationEntity[];
      }
      return conversations as unknown as ConversationEntity[];
    },
    findById: async (id: string): Promise<ConversationEntity | null> => {
      const found = conversations.find((c) => c.id === id);
      return (found as unknown as ConversationEntity) ?? null;
    },
    create: async (): Promise<ConversationEntity> => {
      throw new Error('Not implemented for this test');
    },
    update: async (): Promise<void> => {
      throw new Error('Not implemented for this test');
    },
    delete: async (): Promise<void> => {
      throw new Error('Not implemented for this test');
    },
  } as any;
}

/**
 * Arbitrary: generates a UUID string.
 */
const uuidArb = fc.uuid();

/**
 * Arbitrary: generates a single conversation with a specified projectId.
 */
function makeConversation(id: string, projectId: string | null): InMemoryConversation {
  return {
    id,
    title: `conv-${id.slice(0, 8)}`,
    kind: ConversationKind.AGENT,
    surface: ConversationSurface.CHAT,
    targetId: crypto.randomUUID(),
    messages: [] as never[],
    pinned: false,
    projectId,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

/**
 * Arbitrary that produces:
 * - targetProjectId: the projectId to filter by
 * - matchingIds: unique IDs for conversations that SHOULD match
 * - otherProjectId: a different projectId for non-matching conversations
 * - otherIds: unique IDs for conversations with a different projectId
 * - nullIds: unique IDs for conversations with null projectId
 *
 * All IDs are guaranteed unique via uniqueArray.
 */
const testDataArb = fc
  .record({
    targetProjectId: uuidArb,
    otherProjectId: uuidArb,
    allIds: fc.uniqueArray(uuidArb, { minLength: 0, maxLength: 30 }),
  })
  .filter(({ targetProjectId, otherProjectId }) => targetProjectId !== otherProjectId)
  .chain(({ targetProjectId, otherProjectId, allIds }) =>
    // Split allIds into three groups: matching, other, null
    fc
      .record({
        matchingCount: fc.integer({ min: 0, max: allIds.length }),
      })
      .map(({ matchingCount }) => {
        // Split: first `matchingCount` go to matching, rest split between other and null
        const matchingIds = allIds.slice(0, matchingCount);
        const remaining = allIds.slice(matchingCount);
        const halfRemaining = Math.floor(remaining.length / 2);
        const otherIds = remaining.slice(0, halfRemaining);
        const nullIds = remaining.slice(halfRemaining);

        return { targetProjectId, otherProjectId, matchingIds, otherIds, nullIds };
      }),
  );

describe('Feature: chat-projects-agency-view, Property 11: Filtragem de conversas por projectId', () => {
  it('filtering by a target projectId returns exactly the conversations with that projectId', () => {
    fc.assert(
      fc.asyncProperty(testDataArb, async ({ targetProjectId, otherProjectId, matchingIds, otherIds, nullIds }) => {
        // Build conversations
        const matchingConvs = matchingIds.map((id) => makeConversation(id, targetProjectId));
        const otherConvs = otherIds.map((id) => makeConversation(id, otherProjectId));
        const nullConvs = nullIds.map((id) => makeConversation(id, null));
        const allConversations = [...matchingConvs, ...otherConvs, ...nullConvs];

        const repo = createInMemoryConversationRepository(allConversations);
        const useCase = new QueryConversationsUseCase(makeLogger(), repo);

        // Filter by target projectId
        const result = await useCase.execute({ projectId: targetProjectId as UUID });

        // Compute expected: exactly the matching conversations
        const expectedIds = matchingIds.slice().sort();
        const resultIds = result.map((c) => String(c.id)).sort();

        // Verify: result IDs match expected IDs exactly
        expect(resultIds).toEqual(expectedIds);

        // Verify: every returned conversation has the target projectId
        for (const conv of result) {
          expect(String(conv.projectId)).toBe(targetProjectId);
        }

        // Verify: count matches
        expect(result.length).toBe(matchingIds.length);
      }),
      { numRuns: 100 },
    );
  });
});
