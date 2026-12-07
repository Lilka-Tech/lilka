import { expect, mock, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

const browser = new Window();
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  localStorage: browser.localStorage,
  navigator: browser.navigator,
  HTMLElement: browser.HTMLElement,
  Node: browser.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const frames = new Map<number, FrameRequestCallback>();
let frame = 0;
globalThis.requestAnimationFrame = (cb) => {
  frames.set(++frame, cb);
  return frame;
};
globalThis.cancelAnimationFrame = (id) => {
  frames.delete(id);
};
let subscriptions = 0,
  unsubscriptions = 0;
const handlers = new Map<string, Record<string, any>>();
const subscription = (kind: string) => ({
  subscribe: ({ taskId }: any, callbacks: any) => {
    subscriptions++;
    const row = handlers.get(taskId) ?? {};
    row[kind] = callbacks;
    handlers.set(taskId, row);
    return {
      unsubscribe() {
        unsubscriptions++;
        delete row[kind];
      },
    };
  },
});
const timelines = new Map<string, any>();
const refetch = async () => {};
const noop = () => {};
const utils = {
  worktreeRouter: { listProjectWorktrees: { invalidate: noop } },
  taskRouter: { queryTaskExecutionTimeline: { reset: async () => undefined }, queryTaskComments: { invalidate: noop } },
};
mock.module('@/client/lilka/service', () => ({
  codingAgentsTrpc: { cloudTasks: { subscribeAgencyCloudTasks: { useSubscription: () => ({ data: null, error: null, status: 'idle' }) } } },
  codingAgentsTrpcClient: { cloudTasks: { subscribeAgencyCloudTasks: { subscribe: () => ({ unsubscribe() {} }) } } },
  trpcClient: {
    taskRouter: { subscribeTaskExecutionEvents: subscription('execution') },
    messageRouter: { subscribeTaskMessageStream: subscription('message') },
  },
  trpc: { useUtils: () => utils, taskRouter: { queryTaskExecutionTimeline: { useQuery: ({ taskId }: any) => ({ data: timelines.get(taskId), refetch }) } } },
  apiTrpc: {},
  apiTrpcClient: {},
}));
const { useLiveTaskProgress } = await import('@/client/lilka/features/task-workflow/hooks/useLiveTaskProgress');
test('SC28 actual hook observers share network and avoid per-event React renders across separate event turns', async () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  let renders = 0;
  function Observer({ task }: { task: string }) {
    const state = useLiveTaskProgress({ taskId: task });
    renders++;
    return createElement('output', null, state.status + ':' + state.lines.map((line) => line.text ?? '').join(''));
  }
  const tree = (task: string) => createElement('div', null, createElement(Observer, { task }), createElement(Observer, { task }));
  try {
    await act(() => root.render(tree('one')));
    expect(subscriptions).toBe(2);
    const initial = renders;
    for (let i = 0; i < 100; i++)
      await act(() => {
        handlers.get('one')!.message.onData({ id: `chunk-${i}`, type: 'text-delta', text: String(i) + ',' });
      });
    expect(renders).toBe(initial);
    await act(() => {
      for (const cb of [...frames.values()]) cb(0);
    });
    expect(renders).toBe(initial + 2);
    expect(host.querySelector('output')!.textContent).toEndWith('98,99,');
    await act(() => {
      handlers.get('one')!.execution.onData({ type: 'done' });
    });
    expect([...host.querySelectorAll('output')].every((output) => output.textContent!.startsWith('completed:'))).toBe(true);
    await act(() => root.render(tree('two')));
    expect(subscriptions).toBe(4);
    expect(unsubscriptions).toBe(2);
    expect(host.querySelector('output')!.textContent).toBe('idle:');
  } finally {
    await act(() => root.unmount());
  }
  expect(unsubscriptions).toBe(4);
  expect(frames.size).toBe(0);
});

test('SC28 actual hook mounted on terminal timeline retains status through late flush and restarts explicitly', async () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  const task = 'terminal-mount';
  timelines.set(task, { task: { id: task, status: 'completed' }, messages: [] });
  function Observer() {
    const state = useLiveTaskProgress({ taskId: task });
    return createElement('output', null, state.status + ':' + state.lines.map((line) => line.text ?? '').join(''));
  }
  const flush = () => {
    for (const callback of [...frames.values()]) callback(0);
  };
  const initialSubscriptions = subscriptions,
    initialUnsubscriptions = unsubscriptions;
  try {
    await act(() => root.render(createElement(Observer)));
    await act(flush);
    expect(host.textContent).toBe('completed:');
    expect(subscriptions - initialSubscriptions).toBe(2);
    await act(() => handlers.get(task)!.message.onData({ id: 'terminal-late', type: 'text-delta', text: 'late', executionId: 'terminal-old' }));
    await act(flush);
    expect(host.textContent).toBe('completed:late');
    expect(unsubscriptions).toBe(initialUnsubscriptions);
    await act(() => handlers.get(task)!.message.onData({ id: 'new-run', type: 'text-delta', text: ' new', executionId: 'terminal-new' }));
    await act(flush);
    expect(host.textContent).toBe('running:late new');
  } finally {
    await act(() => root.unmount());
    timelines.delete(task);
  }
  expect(unsubscriptions - initialUnsubscriptions).toBe(2);
  expect(frames.size).toBe(0);
});
