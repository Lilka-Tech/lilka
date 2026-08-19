import { describe, expect, it } from 'bun:test';
import {
  isMessageFlushEvent,
  isTaskLiveStatus,
  isTerminalExecutionEvent,
  TaskLiveSubscriptionManager,
} from '@/client/lilka/features/task-workflow/hooks/task-live-subscription.manager';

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

  it('separates message flush markers from the structural terminal', () => {
    expect(isMessageFlushEvent({ type: 'finish' })).toBe(false);
    expect(isMessageFlushEvent({ type: 'stream-terminal' })).toBe(true);
    expect(isMessageFlushEvent({ type: 'text-delta' })).toBe(false);
    expect(isMessageFlushEvent({ type: 'done' })).toBe(false);
  });
});

describe('TaskLiveSubscriptionManager lifecycle', () => {
  it('cancels execution, message and agency retry timers during teardown', () => {
    const scheduled: unknown[] = [];
    const cleared: unknown[] = [];
    const originalSetTimeout = globalThis.setTimeout;
    const originalClearTimeout = globalThis.clearTimeout;
    globalThis.setTimeout = ((callback: () => void) => {
      const handle = { callback, id: scheduled.length + 1 };
      scheduled.push(handle);
      return handle as unknown as ReturnType<typeof setTimeout>;
    }) as typeof setTimeout;
    globalThis.clearTimeout = ((handle: unknown) => cleared.push(handle)) as typeof clearTimeout;
    try {
      const executionHandlers: Array<{ onError: () => void }> = [];
      const messageHandlers: Array<{ onError: () => void }> = [];
      const agencyHandlers: Array<{ onError: () => void }> = [];
      const client = {
        taskRouter: {
          subscribeTaskExecutionEvents: {
            subscribe: (_input: unknown, handlers: { onError: () => void }) => {
              executionHandlers.push(handlers);
              return { unsubscribe() {} };
            },
          },
          subscribeAgencyTaskExecutionEvents: {
            subscribe: (_input: unknown, handlers: { onError: () => void }) => {
              agencyHandlers.push(handlers);
              return { unsubscribe() {} };
            },
          },
        },
        messageRouter: {
          subscribeTaskMessageStream: {
            subscribe: (_input: unknown, handlers: { onError: () => void }) => {
              messageHandlers.push(handlers);
              return { unsubscribe() {} };
            },
          },
        },
      };
      const manager = new TaskLiveSubscriptionManager(client as never);
      const stopExecution = manager.subscribeExecution('task-1', () => undefined);
      const stopMessage = manager.subscribeMessage('task-1', () => undefined);
      const stopAgency = manager.subscribeAgencyExecution('agency-1', () => undefined);

      executionHandlers[0].onError();
      messageHandlers[0].onError();
      agencyHandlers[0].onError();
      expect(scheduled).toHaveLength(3);

      stopExecution();
      stopMessage();
      stopAgency();
      expect(cleared).toEqual(expect.arrayContaining(scheduled));
    } finally {
      globalThis.setTimeout = originalSetTimeout;
      globalThis.clearTimeout = originalClearTimeout;
    }
  });

  it('keeps the terminal tail and reopens the journal channel on retry', () => {
    const executionHandlers: Array<{ onData: (value: unknown) => void }> = [];
    const messageHandlers: Array<{ onData: (value: unknown) => void }> = [];
    const messageInputs: Array<Record<string, unknown>> = [];
    const client = {
      taskRouter: {
        subscribeTaskExecutionEvents: {
          subscribe: (_input: unknown, handlers: { onData: (value: unknown) => void }) => {
            executionHandlers.push(handlers);
            return { unsubscribe() {} };
          },
        },
        subscribeAgencyTaskExecutionEvents: { subscribe: () => ({ unsubscribe() {} }) },
      },
      messageRouter: {
        subscribeTaskMessageStream: {
          subscribe: (input: Record<string, unknown>, handlers: { onData: (value: unknown) => void }) => {
            messageInputs.push(input);
            messageHandlers.push(handlers);
            return { unsubscribe() {} };
          },
        },
      },
    };
    const manager = new TaskLiveSubscriptionManager(client as never);
    const received: Array<Record<string, unknown>> = [];
    manager.subscribeExecution('task-1', () => undefined);
    manager.subscribeMessage('task-1', (event) => received.push(event));

    executionHandlers[0].onData({ type: 'done', kind: 'task.completed', sequence: 8 });
    messageHandlers[0].onData({ type: 'tool-result', executionId: 'exec-1', sequence: 12, output: 'tail' });
    expect(received).toContainEqual(expect.objectContaining({ output: 'tail' }));
    messageHandlers[0].onData({ type: 'stream-terminal', executionId: 'exec-1', sequence: 12, terminalWatermark: 12 });
    executionHandlers[0].onData({ type: 'step-start', status: 'running', sequence: 9 });

    expect(messageInputs).toHaveLength(2);
    expect(messageInputs[1]).toMatchObject({ executionId: 'exec-1', fromSequence: 12 });
  });

  it('recovers explicitly from a durable gap using the server recovery cursor', async () => {
    const messageHandlers: Array<{ onData: (value: unknown) => void }> = [];
    const messageInputs: Array<Record<string, unknown>> = [];
    const client = {
      taskRouter: {
        subscribeTaskExecutionEvents: { subscribe: () => ({ unsubscribe() {} }) },
        subscribeAgencyTaskExecutionEvents: { subscribe: () => ({ unsubscribe() {} }) },
      },
      messageRouter: {
        subscribeTaskMessageStream: {
          subscribe: (input: Record<string, unknown>, handlers: { onData: (value: unknown) => void }) => {
            messageInputs.push(input);
            messageHandlers.push(handlers);
            return { unsubscribe() {} };
          },
        },
      },
    };
    const manager = new TaskLiveSubscriptionManager(client as never);
    const received: Array<Record<string, unknown>> = [];
    manager.subscribeMessage('task-1', (event) => received.push(event));
    messageHandlers[0].onData({ type: 'stream-gap', executionId: 'exec-1', sequence: 8, recoverySequence: 3 });
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(received[0]).toMatchObject({ type: 'stream-gap' });
    expect(messageInputs[1]).toMatchObject({ executionId: 'exec-1', fromSequence: 3 });
  });

  it('stops probing a terminal epoch after five backoff attempts and still reopens on retry', () => {
    const callbacks: Array<() => void> = [];
    const delays: number[] = [];
    const originalSetTimeout = globalThis.setTimeout;
    globalThis.setTimeout = ((callback: () => void, delay?: number) => {
      callbacks.push(callback);
      delays.push(delay ?? 0);
      return callbacks.length as unknown as ReturnType<typeof setTimeout>;
    }) as typeof setTimeout;
    try {
      const executionHandlers: Array<{ onData: (value: unknown) => void }> = [];
      const messageHandlers: Array<{ onData: (value: unknown) => void }> = [];
      let subscriptions = 0;
      const client = {
        taskRouter: {
          subscribeTaskExecutionEvents: {
            subscribe: (_input: unknown, handlers: { onData: (value: unknown) => void }) => {
              executionHandlers.push(handlers);
              return { unsubscribe() {} };
            },
          },
          subscribeAgencyTaskExecutionEvents: { subscribe: () => ({ unsubscribe() {} }) },
        },
        messageRouter: {
          subscribeTaskMessageStream: {
            subscribe: (_input: unknown, handlers: { onData: (value: unknown) => void }) => {
              subscriptions += 1;
              messageHandlers.push(handlers);
              return { unsubscribe() {} };
            },
          },
        },
      };
      const manager = new TaskLiveSubscriptionManager(client as never);
      manager.subscribeExecution('task-1', () => undefined);
      manager.subscribeMessage('task-1', () => undefined);

      for (let probe = 0; probe < 6; probe += 1) {
        messageHandlers.at(-1)?.onData({ type: 'stream-terminal', executionId: 'exec-1', sequence: 10 });
        callbacks.shift()?.();
      }
      expect(subscriptions).toBe(6);
      expect(delays).toEqual([1_000, 2_000, 4_000, 8_000, 16_000]);

      executionHandlers[0].onData({ type: 'step-start', status: 'running', sequence: 2 });
      expect(subscriptions).toBe(7);
    } finally {
      globalThis.setTimeout = originalSetTimeout;
    }
  });
});
