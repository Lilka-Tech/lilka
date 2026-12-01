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

it('SC28/SC38 resumes exact applied part inside one committed batch and ignores duplicate parts', () => {
  const timers: Array<() => void> = [];
  const oldSet = globalThis.setTimeout,
    oldClear = globalThis.clearTimeout;
  globalThis.setTimeout = ((callback: () => void) => {
    timers.push(callback);
    return timers.length as any;
  }) as any;
  globalThis.clearTimeout = (() => {}) as any;
  try {
    const inputs: any[] = [];
    const handlers: any[] = [];
    const applied: number[] = [];
    const client = {
      messageRouter: {
        subscribeTaskMessageStream: {
          subscribe: (input: any, handler: any) => {
            inputs.push(input);
            handlers.push(handler);
            return { unsubscribe() {} };
          },
        },
      },
    };
    const manager = new TaskLiveSubscriptionManager(client as any);
    const stop = manager.subscribeMessage('fixture-task', (event) => {
      if (typeof event.partIndex === 'number') applied.push(event.partIndex);
    });
    handlers[0].onData({ type: 'text-delta', executionId: 'epoch-a', sequence: 7, partIndex: 0, text: 'A' });
    handlers[0].onData({ type: 'text-delta', executionId: 'epoch-a', sequence: 7, partIndex: 0, text: 'A' });
    handlers[0].onError();
    timers.shift()?.();
    expect(inputs[1]).toMatchObject({ executionId: 'epoch-a', fromSequence: 7, fromPartIndex: 0 });
    handlers[1].onData({ type: 'text-delta', executionId: 'epoch-a', sequence: 7, partIndex: 1, text: 'B' });
    handlers[1].onData({ type: 'text-delta', executionId: 'epoch-a', sequence: 7, partIndex: 2, text: 'C' });
    expect(applied).toEqual([0, 1, 2]);
    handlers[1].onData({ type: 'text-delta', executionId: 'epoch-b', sequence: 1, partIndex: 0, text: 'new epoch' });
    handlers[1].onData({ type: 'text-delta', executionId: 'epoch-a', sequence: 99, partIndex: 9, text: 'stale' });
    handlers[1].onData({ type: 'stream-terminal', executionId: 'epoch-a', sequence: 100, partIndex: 0 });
    expect(applied).toEqual([0, 1, 2, 0]);
    handlers[1].onError();
    timers.shift()?.();
    expect(inputs[2]).toMatchObject({ executionId: 'epoch-b', fromSequence: 1, fromPartIndex: 0 });
    stop();
  } finally {
    globalThis.setTimeout = oldSet;
    globalThis.clearTimeout = oldClear;
  }
});

it('structural epoch B replaces reader A and late A cannot roll back the next cursor', () => {
  const inputs: any[] = [],
    messages: any[] = [],
    execution: any[] = [];
  let closed = 0;
  const client = {
    taskRouter: {
      subscribeTaskExecutionEvents: {
        subscribe: (_i: any, h: any) => {
          execution.push(h);
          return { unsubscribe() {} };
        },
      },
    },
    messageRouter: {
      subscribeTaskMessageStream: {
        subscribe: (i: any, h: any) => {
          inputs.push(i);
          messages.push(h);
          return {
            unsubscribe() {
              closed++;
            },
          };
        },
      },
    },
  };
  const manager = new TaskLiveSubscriptionManager(client as any);
  const applied: any[] = [];
  const offM = manager.subscribeMessage('task', (event) => applied.push(event));
  const offE = manager.subscribeExecution('task', (event) => applied.push(event));
  messages[0].onData({ type: 'text-delta', executionId: 'A', sequence: 9, partIndex: 0, text: 'A' });
  execution[0].onData({ type: 'step-start', executionId: 'B', sequence: 1 });
  expect(closed).toBe(1);
  expect(inputs[1]).toMatchObject({ executionId: 'B', fromSequence: 0 });
  messages[0].onData({ type: 'stream-terminal', executionId: 'A', sequence: 10, partIndex: 0 });
  execution[0].onData({ type: 'done', executionId: 'A', sequence: 2 });
  messages[1].onData({ type: 'text-delta', executionId: 'B', sequence: 1, partIndex: 0, text: 'B' });
  expect(applied.map((event) => event.executionId)).toEqual(['A', 'B', 'B']);
  expect(closed).toBe(1);
  offM();
  offE();
});
