import { describe, expect, it } from 'bun:test';
import { createStreamUiState, reduceStreamEventState } from '@/client/lilka/utils/stream-event-state';

const parent = { type: 'tool-call', toolCallId: 'call-1', toolName: 'execute', input: { code: 'return 1' } };

describe('stream-event-state code-mode reducing', () => {
  it('nests tool calls, results and logs under the execute call', () => {
    const state = createStreamUiState();
    reduceStreamEventState(state, parent);
    reduceStreamEventState(state, {
      type: 'code-mode-tool-call',
      parentToolCallId: 'call-1',
      toolCallId: 'code-1',
      toolName: 'file_read',
      input: { path: '/tmp/a' },
      occurredAt: '2026-01-01T00:00:00.000Z',
    });
    reduceStreamEventState(state, {
      type: 'code-mode-tool-result',
      parentToolCallId: 'call-1',
      toolCallId: 'code-1',
      toolName: 'file_read',
      output: { text: 'hello' },
      status: 'done',
      occurredAt: '2026-01-01T00:00:01.000Z',
    });
    reduceStreamEventState(state, { type: 'code-mode-log', parentToolCallId: 'call-1', level: 'log', text: 'debug line' });

    const call = state.toolCallById.get('call-1');
    expect(call?.children).toHaveLength(1);
    expect(call?.children?.[0]).toMatchObject({ id: 'code-1', name: 'file_read', status: 'done' });
    expect(call?.children?.[0]?.out).toContain('hello');
    expect(call?.logs).toEqual(['debug line']);
  });

  it('buffers nested events that arrive before their parent call', () => {
    const state = createStreamUiState();
    reduceStreamEventState(state, { type: 'code-mode-tool-call', parentToolCallId: 'call-2', toolCallId: 'code-9', toolName: 'grep', input: {} });
    expect(state.pendingCodeMode.get('call-2')).toHaveLength(1);

    reduceStreamEventState(state, { type: 'tool-call', toolCallId: 'call-2', toolName: 'execute', input: { code: 'return 1' } });
    expect(state.pendingCodeMode.size).toBe(0);
    expect(state.toolCallById.get('call-2')?.children?.[0]).toMatchObject({ id: 'code-9', name: 'grep' });
  });

  it('marks a failed nested call as an error with its message', () => {
    const state = createStreamUiState();
    reduceStreamEventState(state, parent);
    reduceStreamEventState(state, {
      type: 'code-mode-tool-result',
      parentToolCallId: 'call-1',
      toolCallId: 'code-2',
      toolName: 'shell',
      error: 'command failed',
      status: 'error',
    });

    expect(state.toolCallById.get('call-1')?.children?.[0]).toMatchObject({ id: 'code-2', status: 'error', errorMessage: 'command failed' });
  });

  it('ignores nested events without a parent id', () => {
    const state = createStreamUiState();
    reduceStreamEventState(state, { type: 'code-mode-log', text: 'orphan' });
    expect(state.parts).toEqual([]);
    expect(state.pendingCodeMode.size).toBe(0);
  });
});
