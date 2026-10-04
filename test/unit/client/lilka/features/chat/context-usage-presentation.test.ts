import { describe, expect, it } from 'bun:test';
import { resolveChatContextUsage } from '@/client/lilka/features/chat/contextUsagePresentation';
import type { ConversationContextCheckpoint } from '@/server/shared/types/message-generation.type';

describe('chat retained-context usage', () => {
  it('estimates existing ACP history when no provider usage was emitted', () => {
    const usage = resolveChatContextUsage({
      messages: [
        { role: 'user', content: 'roda pwd' },
        { role: 'assistant', content: '/Users/test/lilka' },
      ],
    });
    expect(usage?.inputTokens).toBeGreaterThan(0);
    expect(usage?.estimated).toBe(true);
    expect(usage?.contextWindow).toBeUndefined();
  });

  it('does not let an empty streaming usage hide retained context', () => {
    expect(
      resolveChatContextUsage({
        messages: [{ role: 'user', content: 'existing text' }],
        streaming: { usage: {} },
      })?.inputTokens,
    ).toBeGreaterThan(0);
  });

  it('keeps actual current provider consumption, including promptTokens providers', () => {
    expect(
      resolveChatContextUsage({
        messages: [],
        streaming: { usage: { promptTokens: 432, contextWindow: 4096 } },
      }),
    ).toEqual({
      promptTokens: 432,
      inputTokens: 432,
      contextWindow: 4096,
    });
    expect(
      resolveChatContextUsage({
        messages: [{ role: 'assistant', content: 'answer', usage: { inputTokens: 800 } }],
      })?.estimated,
    ).toBeUndefined();
  });

  it('updates older measurements for newer responses instead of showing stale usage', () => {
    const usage = resolveChatContextUsage({
      messages: [
        {
          role: 'assistant',
          content: 'old',
          usage: { inputTokens: 800, contextWindow: 4096 },
        },
        { role: 'user', content: 'next request' },
        { role: 'assistant', content: 'response without ACP metrics' },
      ],
    });
    expect(usage?.inputTokens).toBeGreaterThan(800);
    expect(usage?.contextWindow).toBe(4096);
    expect(usage?.estimated).toBe(true);
  });

  it('counts retained checkpoint summary rather than compressed source messages', () => {
    const checkpoint = {
      summary: 'handoff',
      sourceMessageIds: ['old'],
    } as ConversationContextCheckpoint;
    const usage = resolveChatContextUsage({
      messages: [
        { id: 'old', role: 'user', content: 'x'.repeat(50000) },
        {
          id: 'excluded',
          role: 'user',
          content: 'x'.repeat(50000),
          contextExcluded: true,
        },
        { id: 'new', role: 'user', content: 'continue' },
      ],
      checkpoints: [checkpoint],
    });
    expect(usage?.inputTokens).toBeLessThan(100);
    expect(usage?.inputTokens).toBeGreaterThan(0);
  });

  it('counts tool results and growing live text even without provider metrics', () => {
    const base = [
      {
        role: 'assistant',
        content: 'answer',
        streamParts: [{ type: 'tool-result', result: 'x'.repeat(240) }],
      },
    ];
    const usage = resolveChatContextUsage({
      messages: base,
      streaming: { text: 'y'.repeat(240) },
    });
    expect(usage?.inputTokens).toBeGreaterThanOrEqual(200);
    expect(resolveChatContextUsage({ messages: [] })).toBeNull();
  });
});
