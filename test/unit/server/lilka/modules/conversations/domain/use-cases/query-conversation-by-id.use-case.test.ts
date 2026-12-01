import { describe, expect, it, mock } from 'bun:test';
import { QueryConversationByIdUseCase } from '@/server/lilka/conversations/domain/use-cases/query-conversation-by-id.use-case';

const logger = { info() {}, warn() {}, error() {}, debug() {} } as never;
describe('QueryConversationByIdUseCase context checkpoints', () => {
  it('uses bounded metadata and checkpoint UI page without hydrating message history or canonical checkpoint payload', async () => {
    const conversation = { id: 'conversation-1', title: 'Fixture', messages: undefined };
    const metadata = mock(async () => conversation);
    const full = mock(async () => {
      throw Error('FULL_HISTORY_MUST_NOT_BE_READ');
    });
    const projected = {
      id: 'checkpoint-1',
      version: 1,
      summary: 'Full checkpoint summary is available in details',
      sourceMessageIds: ['m-2'],
      sourceMessageCount: 2,
      coveredUntilMessageId: 'm-2',
      tokensBefore: 100,
      summaryTokens: 10,
      retainedTokens: 20,
      tokensAfter: 30,
      fallbackUsed: true,
      backend: 'acp',
      continuity: 'not_retransmitted',
      createdAt: new Date('2026-08-30T12:00:00Z'),
      detailAvailable: true,
      summaryCharacters: 100000,
    };
    const page = mock(async () => ({ checkpoints: [projected], nextVersion: 1 }));
    const useCase = new QueryConversationByIdUseCase(
      logger,
      { findConversationMetadataById: metadata, findConversationById: full } as never,
      { ensureLinkedTask: async (value: unknown) => value } as never,
      { presentationPage: page, findByOwner: full, findActive: full } as never,
      { list: () => [] } as never,
    );
    const result = await useCase.execute('conversation-1' as never);
    expect(metadata).toHaveBeenCalledTimes(1);
    expect(full).not.toHaveBeenCalled();
    expect(page).toHaveBeenCalledWith('conversation-1');
    expect(result.messages).toEqual([]);
    expect(result.contextCheckpointCursor).toBe(1);
    expect(result.contextCheckpoints).toEqual([projected]);
    expect(result.contextCheckpoints[0]).not.toHaveProperty('modelMetadata');
  });
});
