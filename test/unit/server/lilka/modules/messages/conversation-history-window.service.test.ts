import { describe, expect, it } from 'bun:test';
import type { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';

function createService(options: { maxMessages: number; reserveTokens?: number }) {
  return new ConversationHistoryWindowService(
    {
      lilkaAiHistoryMaxMessages: options.maxMessages,
      lilkaAiHistoryContextReserveTokens: options.reserveTokens ?? 0,
    } as never,
    { info: () => undefined, debug: () => undefined } as never,
  );
}

function message(index: number, content = `message-${index}`): MessageEntity {
  return {
    id: crypto.randomUUID(),
    role: index % 2 === 0 ? MessageRole.USER : MessageRole.ASSISTANT,
    content,
    input: index % 2 === 0 ? content : null,
    output: index % 2 === 0 ? null : content,
    createdAt: new Date(index * 1000),
  } as MessageEntity;
}

const currentPrompt = [{ type: 'text' as const, text: 'continua' }];

describe('ConversationHistoryWindowService', () => {
  it('reports messages removed by the count window', () => {
    const service = createService({ maxMessages: 4 });
    const history = [0, 1, 2, 3, 4, 5].map((index) => message(index));

    const result = service.boundWithExclusions({
      history,
      currentPrompt,
      model: { contextWindow: 1000 } as ModelEntity,
    });

    expect(result.history.map((item) => item.id)).toEqual(history.slice(2).map((item) => item.id));
    expect(result.excluded.map((item) => item.id)).toEqual(history.slice(0, 2).map((item) => item.id));
  });

  it('reports the oldest messages removed by the model token window', () => {
    const service = createService({ maxMessages: 10 });
    const history = [0, 1, 2].map((index) => message(index, 'x'.repeat(40)));

    const result = service.boundWithExclusions({
      history,
      currentPrompt,
      model: { contextWindow: 56 } as ModelEntity,
      maxOutputTokens: 0,
    });

    expect(result.history.map((item) => item.id)).toEqual(history.slice(2).map((item) => item.id));
    expect(result.excluded.map((item) => item.id)).toEqual(history.slice(0, 2).map((item) => item.id));
  });
});
