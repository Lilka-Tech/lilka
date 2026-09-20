import { describe, expect, test } from 'bun:test';
import { waitForNewTerminalTask } from '../../../../../fixtures/cognitive-runtime/wait-for-new-task';

describe('CRU-18/29 independent persisted memory executions', () => {
  test('waits for the new execution even when the previous completed task remains the latest result', async () => {
    const states = [null, { id: 'old', status: 'completed' }, { id: 'new', status: 'running' }, { id: 'new', status: 'completed' }];
    const observed: string[] = [];
    const task = await waitForNewTerminalTask({
      readLatest: async () => states.shift() ?? null,
      priorTaskIds: ['old'],
      signal: AbortSignal.timeout(1000),
      onTask: (current) => observed.push(current.id),
      pollIntervalMs: 1,
    });
    expect(task).toEqual({ id: 'new', status: 'completed' });
    expect(observed).toEqual(['new', 'new']);
    expect(states).toHaveLength(0);
  });

  test.each(['failed', 'cancelled'])('returns a new %s task so the lifecycle assertion reports the actual failure', async (status) => {
    const task = await waitForNewTerminalTask({
      readLatest: async () => ({ id: 'new', status, output: 'failure details' }),
      priorTaskIds: ['old'],
      signal: AbortSignal.timeout(1000),
      onTask: () => {},
    });
    expect(task).toEqual({ id: 'new', status, output: 'failure details' });
  });

  test('cancellation while only a prior task exists stops polling without attributing the old task to this execution', async () => {
    const abort = new AbortController();
    const observed: string[] = [];
    const pending = waitForNewTerminalTask({
      readLatest: async () => {
        abort.abort();
        return { id: 'old', status: 'completed' };
      },
      priorTaskIds: ['old'],
      signal: abort.signal,
      onTask: (task) => observed.push(task.id),
    });
    await expect(pending).rejects.toHaveProperty('name', 'AbortError');
    expect(observed).toEqual([]);
  });
});
