import { describe, expect, test } from 'bun:test';
import {
  appendNarrativeText,
  compactStreamPartsForRead,
  filterRedundantToolInputDeltas,
  isEphemeralStreamPartType,
  isNonJournaledStreamPartType,
  mergePersistableStreamParts,
  mergeReasoningStreamParts,
  mergeTextStreamParts,
  mergeToolCallStreamParts,
} from '@/server/lilka/messages/domain/services/stream-part-coalescence';

describe('stream-part-coalescence', () => {
  test('merges consecutive reasoning deltas', () => {
    const merged = mergeReasoningStreamParts([
      { type: 'reasoning-delta', text: 'a' },
      { type: 'reasoning-delta', text: 'b' },
      { type: 'reasoning-delta', text: 'c' },
    ]);
    expect(merged).toEqual([{ type: 'reasoning-delta', text: 'abc' }]);
  });

  test('preserves whitespace boundaries when merging reasoning deltas', () => {
    const merged = mergeReasoningStreamParts([
      { type: 'reasoning-delta', text: 'visualização' },
      { type: 'reasoning-delta', text: ' são `summary` e `detailed` no' },
      { type: 'reasoning-delta', text: ' contexto.' },
    ]);
    expect(merged).toEqual([{ type: 'reasoning-delta', text: 'visualização são `summary` e `detailed` no contexto.' }]);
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

  test('merges consecutive text deltas', () => {
    const merged = mergeTextStreamParts([
      { type: 'text-delta', text: 'hello ' },
      { type: 'text-delta', text: 'world' },
      { type: 'tool-call', toolCallId: '1', toolName: 'Read', input: {} },
      { type: 'text', text: 'after' },
    ]);
    expect(merged).toEqual([
      { type: 'text-delta', text: 'hello world' },
      { type: 'tool-call', toolCallId: '1', toolName: 'Read', input: {} },
      { type: 'text-delta', text: 'after' },
    ]);
  });

  test('drops tool-input-delta once the tool call input is finalized', () => {
    const filtered = filterRedundantToolInputDeltas([
      { type: 'tool-input-delta', toolCallId: '1', inputTextDelta: '{"path":' },
      { type: 'tool-input-delta', toolCallId: '1', inputTextDelta: '"a.ts"}' },
      { type: 'tool-call', toolCallId: '1', toolName: 'Read', input: { path: 'a.ts' } },
    ]);
    expect(filtered.map((part) => part.type)).toEqual(['tool-call']);
  });

  test('identifies ephemeral and non-journaled stream part types accurately', () => {
    expect(isEphemeralStreamPartType('acp-commands')).toBe(true);
    expect(isNonJournaledStreamPartType('acp-commands')).toBe(true);
    expect(isNonJournaledStreamPartType('context-usage')).toBe(true);
    expect(isNonJournaledStreamPartType('finish')).toBe(true);
    // Compaction lifecycle events remain ephemeral for message streamParts while still journaling trace events.
    expect(isEphemeralStreamPartType('context-compaction-started')).toBe(true);
    expect(isNonJournaledStreamPartType('context-compaction-started')).toBe(false);
    expect(isEphemeralStreamPartType('text-delta')).toBe(false);
    expect(isNonJournaledStreamPartType('tool-call')).toBe(false);
    expect(
      mergePersistableStreamParts([
        { type: 'acp-commands', commands: [{ name: 'plan', description: 'Plan' }] },
        { type: 'text-delta', text: 'hello' },
        { type: 'finish', finishReason: 'stop' },
      ]),
    ).toEqual([{ type: 'text-delta', text: 'hello' }]);
  });

  test('compactStreamPartsForRead coalesces historical text and tool-input noise', () => {
    const compacted = compactStreamPartsForRead([
      { type: 'text-delta', text: 'a' },
      { type: 'text-delta', text: 'b' },
      { type: 'tool-input-delta', toolCallId: '1', inputTextDelta: '{"path":"a.ts"}' },
      { type: 'tool-call', toolCallId: '1', toolName: 'Read', input: { path: 'a.ts' } },
      { type: 'reasoning-delta', text: 'x' },
      { type: 'reasoning-delta', text: 'y' },
    ]);
    expect(compacted).toEqual([
      { type: 'text-delta', text: 'ab' },
      { type: 'tool-call', toolCallId: '1', toolName: 'Read', input: { path: 'a.ts' } },
      { type: 'reasoning-delta', text: 'xy' },
    ]);
  });
});

test('authoritative tool arguments replace a larger draft during persistence and reload', () => {
  const original = { type: 'tool-call' as const, toolCallId: 'writer', toolName: 'memory', input: { body: 'draft', extra: 'never executed' } };
  const final = { type: 'tool-call' as const, toolCallId: 'writer', toolName: 'memory', input: { body: 'saved' }, inputReplaced: true };
  expect(mergeToolCallStreamParts([original, final, original])).toEqual([final]);
});
