import { describe, expect, it } from 'bun:test';
import { QueryConversationByIdUseCase } from '@/server/lilka/conversations/domain/use-cases/query-conversation-by-id.use-case';

const logger = { info() {}, warn() {}, error() {}, debug() {} } as never;

describe('QueryConversationByIdUseCase context checkpoints', () => {
  it('returns only completed conversation checkpoints with a safe chat projection', async () => {
    const conversation = { id: 'conversation-1', messages: [] };
    const useCase = new QueryConversationByIdUseCase(
      logger,
      { findConversationById: async () => conversation } as never,
      { ensureLinkedTask: async (value: unknown) => value } as never,
      {
        findByOwner: async () => [
          {
            id: 'checkpoint-1',
            version: 1,
            status: 'completed',
            summary: 'handoff',
            reason: 'conversation-context-window-fallback',
            sourceReferences: ['message:m-1', 'message:m-2'],
            tokensBefore: 100,
            summaryTokens: 10,
            retainedTokens: 20,
            tokensAfter: 30,
            modelMetadata: { backend: 'acp', apiKey: 'must-not-leak' },
            createdAt: new Date('2026-08-30T12:00:00.000Z'),
          },
          { id: 'checkpoint-failed', version: 2, status: 'failed', summary: null },
        ],
      } as never,
      { list: () => [] } as never,
    );

    const result = (await useCase.execute('conversation-1' as never)) as typeof conversation & { contextCheckpoints: Array<Record<string, unknown>> };

    expect(result.contextCheckpoints).toHaveLength(1);
    expect(result.contextCheckpoints[0]).toMatchObject({
      id: 'checkpoint-1',
      summary: 'handoff',
      sourceMessageIds: ['m-1', 'm-2'],
      coveredUntilMessageId: 'm-2',
      fallbackUsed: true,
      backend: 'acp',
      continuity: 'not_retransmitted',
    });
    expect(result.contextCheckpoints[0]).not.toHaveProperty('modelMetadata');
  });
});
