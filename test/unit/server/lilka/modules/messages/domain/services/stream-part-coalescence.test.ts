import { describe, expect, test } from 'bun:test';
import { appendNarrativeText, mergePersistableStreamParts, mergeReasoningStreamParts } from '@/server/lilka/messages/domain/services/stream-part-coalescence';

describe('stream-part-coalescence', () => {
  test('merges consecutive reasoning deltas', () => {
    const merged = mergeReasoningStreamParts([
      { type: 'reasoning-delta', text: 'a' },
      { type: 'reasoning-delta', text: 'b' },
      { type: 'reasoning-delta', text: 'c' },
    ]);
    expect(merged).toEqual([{ type: 'reasoning-delta', text: 'abc' }]);
  });

  test('keeps reasoning blocks separated by tools', () => {
    const merged = mergeReasoningStreamParts([
      { type: 'reasoning-delta', text: 'before' },
      { type: 'tool-call', toolCallId: '1', toolName: 'run_shell', input: {} },
      { type: 'reasoning-delta', text: 'after' },
    ]);
    expect(merged).toHaveLength(3);
    expect(merged[0]).toEqual({ type: 'reasoning-delta', text: 'before' });
    expect(merged[2]).toEqual({ type: 'reasoning-delta', text: 'after' });
  });

  test('replaces reasoning on ACP upsert without prefix relation', () => {
    expect(appendNarrativeText('abc', 'xyz')).toBe('xyz');
    expect(appendNarrativeText('a', 'abc')).toBe('abc');
  });

  test('mergePersistableStreamParts keeps continuation and final backend parts together', () => {
    const merged = mergePersistableStreamParts([
      { type: 'reasoning-delta', text: 'partial' },
      { type: 'tool-call', toolCallId: '1', toolName: 'run_shell', input: {} },
      { type: 'provider-fallback', from: 'a', to: 'b', providerType: 'model' },
      { type: 'text-delta', text: 'final' },
    ]);
    expect(merged.map((part) => part.type)).toEqual(['reasoning-delta', 'tool-call', 'text-delta']);
  });
});
