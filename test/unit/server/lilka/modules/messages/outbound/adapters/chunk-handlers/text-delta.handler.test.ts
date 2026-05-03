import { describe, expect, it } from 'bun:test';
import { TextDeltaHandler } from '@/server/lilka/messages/outbound/adapters/chunk-handlers/text-delta.handler';

describe('TextDeltaHandler', () => {
  it('splits inline think tags from visible text in the same delta', () => {
    const handler = new TextDeltaHandler();
    const state = { accumulatedText: '', insideThinkTag: false };

    const chunks = [...handler.handle({ type: 'text-delta', text: '<think>private</think>visible' } as any, state)] as unknown[];

    expect(chunks).toEqual([
      { type: 'reasoning-start' },
      { type: 'reasoning-delta', textDelta: 'private' },
      { type: 'reasoning-end' },
      { type: 'text-delta', textDelta: 'visible' },
    ]);
    expect(state.accumulatedText).toBe('visible');
  });
});
