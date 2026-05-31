import { describe, expect, it } from 'bun:test';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';

function createService(maxMessages: number, reserveTokens = 0) {
  return new ConversationHistoryWindowService(
    {
      lilkaAiHistoryMaxMessages: maxMessages,
      lilkaAiHistoryContextReserveTokens: reserveTokens,
    } as any,
    { info: () => {} } as any,
  );
}

function message(id: string, content: string, role = MessageRole.USER) {
  return { id, role, content } as any;
}

describe('ConversationHistoryWindowService', () => {
  it('keeps short conversation history unchanged', () => {
    const service = createService(5);
    const history = [message('m-1', 'first'), message('m-2', 'second')];

    const bounded = service.bound({
      history,
      currentPrompt: [{ type: 'text', text: 'current prompt' }],
      model: { name: 'large-model' },
      maxOutputTokens: 16,
    } as any);

    expect(bounded.map((item) => String(item.id))).toEqual(['m-1', 'm-2']);
  });

  it('windows long conversation history by preserving recent messages', () => {
    const service = createService(3);
    const history = [message('m-1', 'oldest'), message('m-2', 'older'), message('m-3', 'recent'), message('m-4', 'newest')];

    const bounded = service.bound({
      history,
      currentPrompt: [{ type: 'text', text: 'current prompt' }],
      model: { name: 'large-model' },
      maxOutputTokens: 16,
    } as any);

    expect(bounded.map((item) => String(item.id))).toEqual(['m-2', 'm-3', 'm-4']);
  });

  it('applies model context limits after the configured message limit', () => {
    const service = createService(10);
    const history = [
      message('m-1', 'old message text'),
      message('m-2', 'middle message text'),
      message('m-3', 'recent message text'),
      message('m-4', 'newest message text'),
    ];

    const bounded = service.bound({
      history,
      currentPrompt: [{ type: 'text', text: 'current prompt text that must always remain outside the history drop candidates' }],
      model: { name: 'small-model', contextWindow: 45 },
      maxOutputTokens: 8,
    } as any);

    expect(bounded.map((item) => String(item.id))).toEqual(['m-3', 'm-4']);
  });

  it('budgets provider context overhead before retaining history', () => {
    const service = createService(10);
    const history = [message('m-1', 'old message text'), message('m-2', 'middle message text'), message('m-3', 'recent message text')];

    const bounded = service.bound({
      history,
      currentPrompt: [{ type: 'text', text: 'current prompt' }],
      contextOverhead: ['system prompt '.repeat(22)],
      model: { name: 'small-model', contextWindow: 95 },
      maxOutputTokens: 8,
    } as any);

    expect(bounded.map((item) => String(item.id))).toEqual(['m-3']);
  });
});
