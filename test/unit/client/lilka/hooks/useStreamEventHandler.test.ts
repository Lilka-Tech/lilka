import { describe, expect, it } from 'bun:test';
import { useStreamEventHandler } from '@/client/lilka/hooks/useStreamEventHandler';
import { createStreamUiState, parseStreamUiEvent, reduceStreamEventState } from '@/client/lilka/utils/stream-event-state';

describe('useStreamEventHandler shared stream reducer', () => {
  it('exports the expected handler surface', () => {
    expect(typeof useStreamEventHandler).toBe('function');
  });

  it('keeps ordered text, reasoning, and tool events in render parts', () => {
    const state = createStreamUiState();
    reduceStreamEventState(state, { type: 'text-delta', text: 'hello ' });
    reduceStreamEventState(state, { type: 'reasoning-start' });
    reduceStreamEventState(state, { type: 'reasoning-delta', text: 'thinking' });
    reduceStreamEventState(state, { type: 'reasoning-end' });
    reduceStreamEventState(state, { type: 'tool-call', toolCallId: 'tool-1', toolName: 'search', args: { q: 'lilka' } });
    reduceStreamEventState(state, { type: 'tool-result', toolCallId: 'tool-1', toolName: 'search', result: { ok: true } });
    reduceStreamEventState(state, { type: 'text-delta', text: 'done' });

    expect(state.text).toBe('hello done');
    expect(state.parts.map((part) => part.type)).toEqual(['text', 'reasoning', 'tool-call', 'text']);
    expect(state.toolCalls[0]).toMatchObject({ id: 'tool-1', name: 'search', input: '{"q":"lilka"}', out: '{"ok":true}' });
  });

  it('appends reasoning delta aliases while merging tools by identity', () => {
    const state = createStreamUiState();
    reduceStreamEventState(state, { type: 'reasoning-delta', text: 'a' });
    reduceStreamEventState(state, { type: 'reasoning-delta', textDelta: 'ab' });
    reduceStreamEventState(state, { type: 'reasoning-delta', delta: 'abc' });
    reduceStreamEventState(state, { type: 'tool-call', toolCallId: 'same', toolName: 'search', args: { q: 'first' } });
    reduceStreamEventState(state, { type: 'tool-call', toolCallId: 'same', toolName: 'search', input: { q: 'second' } });
    reduceStreamEventState(state, { type: 'tool-result', toolCallId: 'same', toolName: 'search', output: 'ok' });

    expect(state.reasoning).toBe('aababc');
    expect(state.parts.filter((part) => part.type === 'reasoning')).toHaveLength(1);
    expect(state.toolCalls).toHaveLength(1);
    expect(state.parts.filter((part) => part.type === 'tool-call')).toHaveLength(1);
    expect(state.toolCalls[0]).toMatchObject({ input: '{"q":"second"}', out: 'ok' });
  });

  it('parses error events without mutating accumulated state', () => {
    const state = createStreamUiState();
    reduceStreamEventState(state, { type: 'text-delta', text: 'before' });
    const parsed = parseStreamUiEvent({ type: 'error', error: { message: 'upstream failed' } });
    reduceStreamEventState(state, { type: 'error', error: { message: 'upstream failed' } });

    expect(parsed).toMatchObject({ type: 'error', message: 'upstream failed' });
    expect(state.text).toBe('before');
    expect(state.parts).toHaveLength(1);
  });
});

it('keeps legitimate repeated reasoning tokens instead of treating deltas as cumulative snapshots', () => {
  const state = createStreamUiState();
  reduceStreamEventState(state, { type: 'reasoning-delta', text: 'ha' });
  reduceStreamEventState(state, { type: 'reasoning-delta', textDelta: 'ha' });
  reduceStreamEventState(state, { type: 'reasoning-delta', delta: '!' });
  expect(state.reasoning).toBe('haha!');
});
