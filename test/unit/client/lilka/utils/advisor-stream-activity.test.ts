import { expect, it } from 'bun:test';
import { createStreamUiState, reduceStreamEventState } from '@/client/lilka/utils/stream-event-state';

it('preserves who delegated, input, shared evidence and returned control in activity (ACP-04)', () => {
  const state = createStreamUiState();
  reduceStreamEventState(state, {
    type: 'advisor-start',
    advisorSessionId: 'session',
    advisorId: 'helper',
    advisorName: 'Writer',
    callerAgentId: 'primary',
    input: 'Draft one proposal',
    sharedContext: 'Only event 2',
    contextPolicy: { includeMemory: false, includeKnowledge: false, includeGuides: false },
    control: 'consult',
    depth: 1,
  });
  reduceStreamEventState(state, {
    type: 'advisor-done',
    advisorSessionId: 'session',
    result: 'Proposed bounded edit',
    control: 'consult',
    controlOwnerId: 'primary',
  });
  expect(state.parts).toHaveLength(1);
  expect(state.toolCalls[0].rawInput).toEqual({
    callerAgentId: 'primary',
    recipientAgentId: 'helper',
    input: 'Draft one proposal',
    sharedContext: 'Only event 2',
    contextPolicy: { includeMemory: false, includeKnowledge: false, includeGuides: false },
    control: 'consult',
    depth: 1,
  });
  expect(state.toolCalls[0].rawOutput).toEqual({ result: 'Proposed bounded edit', control: 'consult', controlOwnerId: 'primary' });
  expect(state.toolCalls[0].status).toBe('done');
});

it('keeps concurrent delegation failures separate from completed transfers (ACP-04/10)', () => {
  const state = createStreamUiState();
  for (const id of ['a', 'b'])
    reduceStreamEventState(state, { type: 'advisor-start', advisorSessionId: id, advisorId: id, advisorName: id, control: 'transfer', depth: 1 });
  reduceStreamEventState(state, { type: 'advisor-done', advisorSessionId: 'a', result: 'Delivered', control: 'transfer', controlOwnerId: 'a' });
  reduceStreamEventState(state, { type: 'advisor-error', advisorSessionId: 'b', error: 'Cancelled' });
  expect(state.parts).toHaveLength(2);
  expect(state.toolCalls[0].rawOutput).toEqual({ result: 'Delivered', control: 'transfer', controlOwnerId: 'a' });
  expect(state.toolCalls[0].status).toBe('done');
  expect(state.toolCalls[1].status).toBe('error');
});
