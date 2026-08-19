import { describe, expect, it } from 'bun:test';
import { appendLiveProgressLine } from '@/client/lilka/features/console/views/AgenciesView/LiveProgress';
import {
  buildLiveTaskProgressLinesFromTimeline,
  type LiveTaskProgressState,
  mergeProgressLines,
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
