import { describe, expect, it } from 'bun:test';
import { ConversationCompactionService } from '@/server/lilka/messages/domain/services/conversation-compaction.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function message(id: string, text: string) {
  return {
    id,
    role: 'user',
    input: text,
    output: null,
    content: text,
    createdAt: new Date('2026-07-29T12:00:00.000Z'),
  } as any;
}

describe('ConversationCompactionService checkpoints', () => {
  it('uses the active immutable checkpoint as the source for the next summary', async () => {
    const appended: Array<Record<string, unknown>> = [];
    const activeCheckpoint = {
      id: 'checkpoint-1',
      ownerType: 'conversation',
      ownerId: 'conversation-id',
      version: 1,
      summary: 'legacy summary',
      tokensBefore: 10,
      createdAt: new Date('2026-07-28T12:00:00.000Z'),
    };
    const checkpoints = {
      append: async (input: Record<string, unknown>) => {
        appended.push(input);
        return { id: `checkpoint-${appended.length + 1}`, version: appended.length + 1, ...input };
      },
    };
    const service = new ConversationCompactionService(
      {
        estimateMessagesTokens: () => 12,
        estimateTextTokens: (text: string) => Math.ceil(text.length / 4),
      } as any,
      checkpoints as any,
      createPinoLoggerMock() as any,
    );

    const result = await service.compact({
      conversationId: activeCheckpoint.ownerId as any,
      existingCheckpoint: activeCheckpoint as any,
      messages: [message('message-1', 'new context')],
      agentModel: null,
    });

    expect(result?.summary).toContain('legacy summary');
    expect(result).toMatchObject({ id: 'checkpoint-2', version: 2 });
    expect(appended).toHaveLength(1);
    expect(appended[0]).toMatchObject({
      reason: 'conversation-context-window-fallback',
      sourceReferences: ['message:message-1'],
      tokensBefore: 22,
    });
  });

  it('records a failed summary attempt before the fallback checkpoint', async () => {
    const appended: Array<Record<string, unknown>> = [];
    const service = new ConversationCompactionService(
      {
        estimateMessagesTokens: () => 12,
        estimateTextTokens: (text: string) => Math.ceil(text.length / 4),
      } as any,
      {
        append: async (input: Record<string, unknown>) => {
          appended.push(input);
          return { id: `checkpoint-${appended.length}`, version: appended.length, ...input };
        },
      } as any,
      createPinoLoggerMock() as any,
    );

    await service.compact({
      conversationId: 'conversation-id' as any,
      existingCheckpoint: null,
      messages: [message('message-1', 'new context')],
      agentModel: {
        specificationVersion: 'v3',
        provider: 'test',
        modelId: 'failing-model',
        supportedUrls: {},
        doGenerate: async () => {
          throw new Error('provider unavailable');
        },
        doStream: async () => {
          throw new Error('provider unavailable');
        },
      } as any,
    });

    expect(appended.map((checkpoint) => checkpoint.status ?? 'completed')).toEqual(['failed', 'completed']);
    expect(appended[0]).toMatchObject({ reason: 'conversation-summary-agent-model-failed' });
    expect(appended[1]).toMatchObject({ reason: 'conversation-context-window-fallback' });
  });
});
