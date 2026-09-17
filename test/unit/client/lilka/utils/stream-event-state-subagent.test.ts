import { describe, expect, it } from 'bun:test';
import { createStreamUiState, reduceStreamEventState } from '@/client/lilka/utils/stream-event-state';

describe('stream-event-state subagent reducing', () => {
  it('creates a subagent on subagent-start and accumulates text', () => {
    const state = createStreamUiState();
    reduceStreamEventState(state, { type: 'subagent-start', subagentId: 'w1', depth: 1, role: 'Researcher' });
    reduceStreamEventState(state, { type: 'subagent-text-delta', subagentId: 'w1', depth: 1, text: 'Hello ' });
    reduceStreamEventState(state, { type: 'subagent-text-delta', subagentId: 'w1', depth: 1, text: 'world' });

    const sub = state.subagents.get('w1');
    expect(sub).toBeDefined();
    expect(sub?.role).toBe('Researcher');
    expect(sub?.status).toBe('running');
    expect(sub?.text).toBe('Hello world');
  });

  it('records tool calls but skips ask_parent (surfaced via question/answer)', () => {
    const state = createStreamUiState();
    reduceStreamEventState(state, { type: 'subagent-start', subagentId: 'w1', depth: 1, role: 'W' });
    reduceStreamEventState(state, { type: 'subagent-tool-call', subagentId: 'w1', depth: 1, toolName: 'read_file', args: { path: 'a.ts' } });
    reduceStreamEventState(state, { type: 'subagent-tool-call', subagentId: 'w1', depth: 1, toolName: 'ask_parent', args: { question: 'q' } });

    const sub = state.subagents.get('w1');
    expect(sub?.toolCalls).toHaveLength(1);
    expect(sub?.toolCalls[0]?.name).toBe('read_file');
  });

  it('tracks an ask_parent question -> answer round-trip', () => {
    const state = createStreamUiState();
    reduceStreamEventState(state, { type: 'subagent-start', subagentId: 'w1', depth: 1, role: 'W' });
    reduceStreamEventState(state, { type: 'subagent-question', subagentId: 'w1', depth: 1, questionId: 'q1', question: 'Which DB?', context: 'weighing' });

    let sub = state.subagents.get('w1');
    expect(sub?.dialogue).toHaveLength(1);
    expect(sub?.dialogue[0]?.status).toBe('pending');
    expect(sub?.dialogue[0]?.question).toBe('Which DB?');
    expect(sub?.dialogue[0]?.context).toBe('weighing');

    reduceStreamEventState(state, { type: 'subagent-answer', subagentId: 'w1', depth: 1, questionId: 'q1', answer: 'Postgres' });
    sub = state.subagents.get('w1');
    expect(sub?.dialogue[0]?.status).toBe('answered');
    expect(sub?.dialogue[0]?.answer).toBe('Postgres');
  });

  it('marks a subagent done and error', () => {
    const state = createStreamUiState();
    reduceStreamEventState(state, { type: 'subagent-start', subagentId: 'a', depth: 1, role: 'A' });
    reduceStreamEventState(state, { type: 'subagent-start', subagentId: 'b', depth: 1, role: 'B' });
    reduceStreamEventState(state, { type: 'subagent-done', subagentId: 'a', depth: 1, result: 'final A' });
    reduceStreamEventState(state, { type: 'subagent-error', subagentId: 'b', depth: 1, error: 'boom' });

    expect(state.subagents.get('a')?.status).toBe('done');
    expect(state.subagents.get('a')?.text).toBe('final A');
    expect(state.subagents.get('b')?.status).toBe('error');
    expect(state.subagents.get('b')?.text).toBe('boom');
  });

  it('supports multiple concurrent subagents independently', () => {
    const state = createStreamUiState();
    reduceStreamEventState(state, { type: 'subagent-start', subagentId: 'w1', depth: 1, role: 'W1' });
    reduceStreamEventState(state, { type: 'subagent-start', subagentId: 'w2', depth: 1, role: 'W2' });
    reduceStreamEventState(state, { type: 'subagent-question', subagentId: 'w1', depth: 1, questionId: 'q1', question: 'Q1' });
    reduceStreamEventState(state, { type: 'subagent-question', subagentId: 'w2', depth: 1, questionId: 'q2', question: 'Q2' });
    reduceStreamEventState(state, { type: 'subagent-answer', subagentId: 'w2', depth: 1, questionId: 'q2', answer: 'A2' });

    expect(state.subagents.size).toBe(2);
    expect(state.subagents.get('w1')?.dialogue[0]?.status).toBe('pending');
    expect(state.subagents.get('w2')?.dialogue[0]?.status).toBe('answered');
    expect(state.subagents.get('w2')?.dialogue[0]?.answer).toBe('A2');
  });

  it('ignores events for unknown subagents (no start)', () => {
    const state = createStreamUiState();
    reduceStreamEventState(state, { type: 'subagent-text-delta', subagentId: 'ghost', depth: 1, text: 'x' });
    expect(state.subagents.size).toBe(0);
  });
});
