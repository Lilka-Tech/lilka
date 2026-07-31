import { describe, expect, it } from 'bun:test';
import { PrepareConversationContextUseCase } from '@/server/lilka/messages/domain/use-cases/prepare-conversation-context.use-case';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('PrepareConversationContextUseCase checkpoints', () => {
  it('uses the active append-only checkpoint as the effective conversation summary', async () => {
    const history = [{ id: 'message-2', content: 'recent message' }] as any[];
    const service = new PrepareConversationContextUseCase(
      {
        boundWithExclusions: () => ({ history, excluded: [] }),
      } as any,
      { markMessagesExcludedFromContext: async () => undefined } as any,
      {
        findActive: async () => ({
          id: 'checkpoint-2',
          ownerType: 'conversation',
          ownerId: 'conversation-id',
          version: 2,
          summary: 'authoritative checkpoint summary',
        }),
      } as any,
      { compact: async () => undefined } as any,
      {} as any,
      createPinoLoggerMock() as any,
    );

    const result = await service.execute({
      conversationId: 'conversation-id' as any,
      strategy: AgentContextStrategy.COMPACTION,
      history: history as any,
      currentPrompt: [{ type: 'text', text: 'continue' }],
      model: { id: 'model-1', name: 'Qwen' } as any,
    });

    expect(result.history).toEqual(history);
    expect(result.conversationContext).toContain('authoritative checkpoint summary');
  });
});
