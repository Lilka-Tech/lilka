import { describe, expect, it } from 'bun:test';
import { isTaskLiveStatus, isTerminalExecutionEvent } from '@/client/lilka/features/task-workflow/hooks/task-live-subscription.manager';

describe('task-live-subscription.manager helpers', () => {
  it('detects live task statuses', () => {
    expect(isTaskLiveStatus('running')).toBe(true);
    expect(isTaskLiveStatus('pending')).toBe(true);
    expect(isTaskLiveStatus('completed')).toBe(false);
    expect(isTaskLiveStatus(null)).toBe(false);
  });

  it('detects terminal execution events', () => {
    expect(isTerminalExecutionEvent({ type: 'done' })).toBe(true);
    expect(isTerminalExecutionEvent({ type: 'error' })).toBe(true);
    expect(isTerminalExecutionEvent({ kind: 'task.failed' })).toBe(true);
    expect(isTerminalExecutionEvent({ type: 'step-start' })).toBe(false);
  });
});
