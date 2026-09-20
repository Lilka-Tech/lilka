import { expect, test } from 'bun:test';
import { createStreamUiState, reduceStreamEventState } from '@/client/lilka/utils/stream-event-state';

test('CRU-26 renders authoritative memory arguments even when shorter than the controller draft', () => {
  const state = createStreamUiState();
  reduceStreamEventState(state, {
    type: 'tool-call',
    toolCallId: 'write',
    toolName: 'write_operational_memory',
    input: { body: 'long initial draft that was not executed' },
  });
  reduceStreamEventState(state, {
    type: 'tool-call',
    toolCallId: 'write',
    toolName: 'write_operational_memory',
    input: { body: 'saved' },
    inputReplaced: true,
  });
  reduceStreamEventState(state, { type: 'tool-result', toolCallId: 'write', toolName: 'write_operational_memory', output: { success: true } });
  expect(state.toolCalls).toHaveLength(1);
  expect(state.toolCalls[0].input).toBe(JSON.stringify({ body: 'saved' }));
  expect(state.toolCalls[0].rawInput).toEqual({ body: 'saved' });
  expect(state.parts.filter((part) => part.type === 'tool-call')).toHaveLength(1);
});
