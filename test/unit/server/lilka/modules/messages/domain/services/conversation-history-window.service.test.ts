import { describe, expect, it } from 'bun:test';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';

function createService(maxMessages: number, reserveTokens = 0) {
  return new ConversationHistoryWindowService(
    {
      lilkaAiHistoryMaxMessages: maxMessages,
      lilkaAiHistoryContextReserveTokens: reserveTokens,
    } as any,
    { info: () => {}, debug: () => {} } as any,
  );
}

function message(id: string, content: string, role = MessageRole.USER) {
  return { id, role, content } as any;
}

function assistantMessage(id: string, output: string, reasoning: string) {
  return {
    id,
    role: MessageRole.ASSISTANT,
    content: output,
    output,
    streamParts: [{ type: 'reasoning-delta', text: reasoning }],
  } as any;
}

describe('ConversationHistoryWindowService', () => {
  it('uses the same conservative token ratio as provider preflight', () => {
    expect(createService(5).estimateTextTokens('x'.repeat(240))).toBe(100);
  });

  it('keeps short conversation history unchanged', () => {
    const service = createService(5);
    const history = [message('m-1', 'first'), message('m-2', 'second')];

    const bounded = service.bound({
      history,
      currentPrompt: [{ type: 'text', text: 'current prompt' }],
      model: { name: 'large-model' },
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
    } as any);

    expect(bounded.map((item) => String(item.id))).toEqual(['m-2', 'm-3', 'm-4']);
  });

  it('bounds ACP history only by the configured message count', () => {
    const service = createService(2, 10_000);
    const history = [message('m-1', 'oldest'), message('m-2', 'recent'), message('m-3', 'newest')];

    const bounded = service.boundByCount(history);

    expect(bounded.history.map((item) => item.id)).toEqual(['m-2', 'm-3']);
    expect(bounded.excluded.map((item) => item.id)).toEqual(['m-1']);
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
      model: { name: 'small-model', contextWindow: 37 },
    } as any);

    expect(bounded.map((item) => String(item.id))).toEqual([]);
  });

  it('budgets provider context overhead before retaining history', () => {
    const service = createService(10);
    const history = [message('m-1', 'old message text'), message('m-2', 'middle message text'), message('m-3', 'recent message text')];

    const bounded = service.bound({
      history,
      currentPrompt: [{ type: 'text', text: 'current prompt' }],
      contextOverhead: ['system prompt '.repeat(22)],
      model: { name: 'small-model', contextWindow: 87 },
    } as any);

    expect(bounded.map((item) => String(item.id))).toEqual([]);
  });

  it('budgets consolidated persisted assistant reasoning sent back to the model', () => {
    const service = createService(10);
    const history = [
      message('m-1', 'small user message'),
      assistantMessage('m-2', 'short answer', 'long hidden thinking '.repeat(60)),
      message('m-3', 'newest user message'),
    ];

    const bounded = service.bound({
      history,
      currentPrompt: [{ type: 'text', text: 'current prompt' }],
      model: { name: 'small-model', contextWindow: 125 },
    } as any);

    expect(bounded.map((item) => String(item.id))).toEqual(['m-3']);
  });
});
