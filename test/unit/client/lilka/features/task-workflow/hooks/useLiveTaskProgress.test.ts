import { describe, expect, it } from 'bun:test';
import { appendLiveProgressLine } from '@/client/lilka/features/console/views/AgenciesView/LiveProgress';
import {
  applyAgencyExecutionEventToTask,
  buildLiveTaskProgressLinesFromTimeline,
  type LiveTaskProgressState,
  mergeAgencyKanbanTasksWithExecutionEvent,
  mergeProgressLines,
  persistedWorkspaceProjectId,
  reduceLiveTaskProgressEvent,
} from '@/client/lilka/features/task-workflow/hooks/useLiveTaskProgress';

function emptyState(): LiveTaskProgressState {
  return {
    lines: [],
    status: 'idle',
    errorMessage: null,
  };
}

describe('useLiveTaskProgress orchestration helpers', () => {
  it('marks live progress as running on step start', () => {
    const next = reduceLiveTaskProgressEvent(emptyState(), {
      type: 'step-start',
      taskId: 'task-1',
      stepId: 'step-1',
      stepName: 'Draft',
      attempt: 1,
    });

    expect(next.status).toBe('running');
    expect(next.errorMessage).toBeNull();
    expect(next.lines).toHaveLength(1);
    expect(next.lines[0].kind).toBe('step-start');
    expect(next.lines[0].stepName).toBe('Draft');
  });

  it('accumulates progress events into live lines', () => {
    const started = reduceLiveTaskProgressEvent(emptyState(), {
      type: 'step-start',
      stepName: 'Draft',
    });
    const next = reduceLiveTaskProgressEvent(started, {
      type: 'text-delta',
      stepName: 'Draft',
      text: 'Working',
    });

    expect(next.status).toBe('running');
    expect(next.lines).toHaveLength(2);
    expect(next.lines[1].kind).toBe('text-delta');
    expect(next.lines[1].text).toBe('Working');
  });

  it('marks live progress as completed without appending a synthetic line', () => {
    const running = reduceLiveTaskProgressEvent(emptyState(), {
      type: 'step-start',
      stepName: 'Draft',
    });
    const next = reduceLiveTaskProgressEvent(running, {
      type: 'done',
      taskId: 'task-1',
    });

    expect(next.status).toBe('completed');
    expect(next.errorMessage).toBeNull();
    expect(next.lines).toHaveLength(1);
  });

  it('marks live progress as errored and preserves the error line', () => {
    const next = reduceLiveTaskProgressEvent(emptyState(), {
      type: 'error',
      taskId: 'task-1',
      stepName: 'Review',
      error: 'Review failed',
    });

    expect(next.status).toBe('error');
    expect(next.errorMessage).toBe('Review failed');
    expect(next.lines).toHaveLength(1);
    expect(next.lines[0].kind).toBe('error');
    expect(next.lines[0].text).toBe('Review failed');
  });

  it('merges timeline events and message stream parts', () => {
    const lines = buildLiveTaskProgressLinesFromTimeline({
      task: { id: 'task-1' },
      events: [{ type: 'step-start', stepName: 'Event step', createdAt: '2026-01-01T00:00:01.000Z' }],
      messages: [{ stepId: 'step-1', createdAt: '2026-01-01T00:00:02.000Z', streamParts: [{ type: 'text-delta', text: 'Message part' }] }],
    });

    expect(lines).toHaveLength(2);
    expect(lines[0].kind).toBe('step-start');
    expect(lines[0].stepName).toBe('Event step');
    expect(lines[1].kind).toBe('text-delta');
    expect(lines[1].text).toBe('Message part');
  });

  it('hydrates live progress from message stream parts when no events exist', () => {
    const lines = buildLiveTaskProgressLinesFromTimeline({
      task: { id: 'task-1' },
      events: [],
      messages: [{ stepId: 'step-1', streamParts: [{ type: 'text-delta', text: 'Message part' }] }],
    });

    expect(lines).toHaveLength(1);
    expect(lines[0].kind).toBe('text-delta');
    expect(lines[0].text).toBe('Message part');
  });

  it('marks task-updated events as running progress', () => {
    const next = reduceLiveTaskProgressEvent(emptyState(), {
      type: 'task-updated',
      status: 'running',
      taskId: 'task-1',
    });

    expect(next.status).toBe('running');
  });

  it('merges timeline and live lines without dropping streamed text', () => {
    const merged = mergeProgressLines(
      [{ id: '1', kind: 'step-start', stepName: 'Draft' }],
      [{ id: '2', kind: 'text-delta', stepName: 'Draft', text: 'Hello' }],
    );

    expect(merged).toHaveLength(2);
    expect(merged[1].text).toBe('Hello');
  });

  it('bounds coalesced live text by UTF-8 bytes', () => {
    const first = appendLiveProgressLine([], { id: '1', kind: 'text-delta', text: '🙂'.repeat(70_000) });
    const merged = appendLiveProgressLine(first, { id: '2', kind: 'text-delta', text: 'tail' });

    expect(new TextEncoder().encode(merged[0].text ?? '').byteLength).toBeLessThanOrEqual(256 * 1024);
    expect(merged[0].text?.endsWith('tail')).toBe(true);
  });
});

describe('applyAgencyExecutionEventToTask', () => {
  it('advances stepId and records the running step on step-start', () => {
    const task = { id: 'task-1', status: 'running', stepId: 'step-1', stepExecutions: [] };
    const next = applyAgencyExecutionEventToTask(task, {
      type: 'step-start',
      taskId: 'task-1',
      stepId: 'step-2',
      stepName: 'Review',
      attempt: 1,
      createdAt: '2026-01-01T00:00:02.000Z',
    });

    expect(next.stepId).toBe('step-2');
    expect(next.stepExecutions).toEqual([
      { stepId: 'step-2', stepName: 'Review', agentName: null, status: 'running', attempt: 1, startedAt: '2026-01-01T00:00:02.000Z' },
    ]);
  });

  it('leaves stepId untouched on step-done', () => {
    const task = {
      id: 'task-1',
      status: 'running',
      stepId: 'step-2',
      stepExecutions: [{ stepId: 'step-2', stepName: 'Review', status: 'running', attempt: 1 }],
    };
    const next = applyAgencyExecutionEventToTask(task, {
      type: 'step-done',
      taskId: 'task-1',
      stepId: 'step-2',
      attempt: 1,
      createdAt: '2026-01-01T00:00:03.000Z',
    });

    expect(next.stepId).toBe('step-2');
    expect((next.stepExecutions as Array<{ status: string }>)[0].status).toBe('completed');
  });

  it('replaces the task wholesale on task-updated, discarding any prior optimistic stepId', () => {
    const task = { id: 'task-1', status: 'running', stepId: 'step-1', stepExecutions: [] };
    const fresh = { id: 'task-1', status: 'running', stepId: 'step-3', stepExecutions: [{ stepId: 'step-3', status: 'running' }] };
    const next = applyAgencyExecutionEventToTask(task, { type: 'task-updated', taskId: 'task-1', task: fresh });

    expect(next).toBe(fresh);
  });
});

describe('mergeAgencyKanbanTasksWithExecutionEvent', () => {
  it('bootstraps a task from step-start when it is missing from the kanban cache', () => {
    const next = mergeAgencyKanbanTasksWithExecutionEvent([], 'task-1', {
      type: 'step-start',
      taskId: 'task-1',
      stepId: 'step-1',
      stepName: 'Draft',
      attempt: 1,
      createdAt: '2026-01-01T00:00:01.000Z',
    });

    expect(next).toHaveLength(1);
    expect(next[0].id).toBe('task-1');
    expect(next[0].stepId).toBe('step-1');
    expect(next[0].status).toBe('running');
    expect(next[0].stepExecutions).toEqual([
      { stepId: 'step-1', stepName: 'Draft', agentName: null, status: 'running', attempt: 1, startedAt: '2026-01-01T00:00:01.000Z' },
    ]);
  });

  it('inserts task-updated payloads when the task is not cached yet', () => {
    const fresh = { id: 'task-1', status: 'running', stepId: 'step-1', stepExecutions: [], createdAt: '2026-01-01T00:00:00.000Z' };
    const next = mergeAgencyKanbanTasksWithExecutionEvent([], 'task-1', {
      type: 'task-updated',
      taskId: 'task-1',
      task: fresh,
    });

    expect(next).toEqual([fresh]);
  });

  it('keeps the list unchanged for non-bootstrap events when the task is missing', () => {
    const next = mergeAgencyKanbanTasksWithExecutionEvent([], 'task-1', {
      type: 'text-delta',
      taskId: 'task-1',
      text: 'hello',
    });

    expect(next).toEqual([]);
  });

  it('updates an existing cached task in place', () => {
    const current = [{ id: 'task-1', status: 'running', stepId: 'step-1', stepExecutions: [], createdAt: '2026-01-01T00:00:00.000Z' }];
    const next = mergeAgencyKanbanTasksWithExecutionEvent(current, 'task-1', {
      type: 'step-start',
      taskId: 'task-1',
      stepId: 'step-2',
      stepName: 'Review',
      attempt: 1,
      createdAt: '2026-01-01T00:00:02.000Z',
    });

    expect(next).toHaveLength(1);
    expect(next[0].stepId).toBe('step-2');
  });
});

describe('replay reconciliation', () => {
  it('deduplicates a rebuilt timeline step and its live transport UUID', () => {
    const timeline = buildLiveTaskProgressLinesFromTimeline({
      task: { id: 't' },
      messages: [],
      events: [{ id: 'rebuilt', taskId: 't', stepId: 's', type: 'step-start', attempt: 1 }],
    });
    const live = reduceLiveTaskProgressEvent(emptyState(), { id: 'transport-uuid', taskId: 't', stepId: 's', type: 'step-start', attempt: 1 });
    expect(mergeProgressLines(timeline, live.lines)).toHaveLength(1);
  });
  it('keeps simultaneous branches and attempts distinct', () => {
    let state = emptyState();
    for (const [stepId, attempt] of [
      ['a', 1],
      ['b', 1],
      ['a', 2],
    ] as const) {
      state = reduceLiveTaskProgressEvent(state, { taskId: 't', stepId, attempt, type: 'step-start' });
    }
    expect(state.lines).toHaveLength(3);
  });
  it('does not stop an execution on a retryable step failure', () => {
    const state = reduceLiveTaskProgressEvent({ ...emptyState(), status: 'running' }, { type: 'error', kind: 'step.failed', error: 'retryable', stepId: 's' });
    expect(state.status).toBe('running');
    expect(state.lines.at(-1)?.text).toBe('retryable');
  });
});

describe('persisted workspaces', () => {
  it('invalidates only the project identified by persisted task metadata', () => {
    expect(
      persistedWorkspaceProjectId({
        type: 'task-updated',
        task: { projectId: 'project-a', worktreePath: '/qa/worktree', worktreePersistedAt: '2026-10-17T00:00:00Z' },
      }),
    ).toBe('project-a');
    expect(persistedWorkspaceProjectId({ type: 'task-updated', task: { projectId: 'project-b', worktreePath: '/qa/pending' } })).toBeNull();
    expect(persistedWorkspaceProjectId({ type: 'text-delta', projectId: 'project-a', text: 'workspace persisted' })).toBeNull();
  });
});

it('preserves the localized step-name fallback after extracting the shared progress reducer', () => {
  const result = applyAgencyExecutionEventToTask({ id: 'task' }, { type: 'step-start', taskId: 'task', stepId: 'step' });
  expect(typeof (result.stepExecutions as any[])[0].stepName).toBe('string');
  expect((result.stepExecutions as any[])[0].stepName.length).toBeGreaterThan(0);
});
