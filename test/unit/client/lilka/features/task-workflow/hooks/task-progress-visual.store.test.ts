import { expect, test } from 'bun:test';
import { TaskProgressVisualStore } from '@/client/lilka/features/task-workflow/hooks/task-progress-visual.store';

function fixture() {
  const handlers = new Map<string, Record<string, (event: Record<string, unknown>) => void>>();
  let subscriptions = 0,
    unsubscriptions = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const timers = new Map<number, () => void>();
  let id = 0;
  const subscribe = (kind: string) => (task: string, receive: (event: Record<string, unknown>) => void) => {
    subscriptions++;
    const rows = handlers.get(task) ?? {};
    rows[kind] = receive;
    handlers.set(task, rows);
    return () => {
      unsubscriptions++;
      delete rows[kind];
    };
  };
  const store = new TaskProgressVisualStore(
    { subscribeExecution: subscribe('execution'), subscribeMessage: subscribe('message') },
    {
      requestFrame: (cb) => {
        frames.set(++id, cb);
        return id;
      },
      cancelFrame: (i) => {
        frames.delete(i);
      },
      setFallback: (cb) => {
        timers.set(++id, cb);
        return id as any;
      },
      clearFallback: (i) => {
        timers.delete(i as any);
      },
    },
  );
  return {
    store,
    emit: (task: string, kind: string, event: Record<string, unknown>) => handlers.get(task)?.[kind]?.(event),
    flush: () => {
      for (const cb of [...frames.values()]) cb(0);
    },
    fallback: () => {
      for (const cb of [...timers.values()]) cb();
    },
    get stats() {
      return { subscriptions, unsubscriptions, frames: frames.size, timers: timers.size };
    },
  };
}
test('SC28 two observers share transport and one visual flush for a 1000-event burst', () => {
  const f = fixture();
  const a: any[] = [],
    b: any[] = [];
  const offA = f.store.subscribe('task', (s) => a.push(s));
  const offB = f.store.subscribe('task', (s) => b.push(s));
  for (let i = 0; i < 1000; i++) f.emit('task', 'message', { id: `delta-${i}`, type: 'text-delta', text: String(i) + ',' });
  expect(f.stats.subscriptions).toBe(2);
  expect(a).toHaveLength(0);
  expect(b).toHaveLength(0);
  f.flush();
  expect(a).toHaveLength(1);
  expect(b[0]).toBe(a[0]);
  expect(a[0].lines.at(-1).text).toBe(Array.from({ length: 1000 }, (_, i) => i + ',').join(''));
  offA();
  expect(f.stats.unsubscriptions).toBe(0);
  offB();
  expect(f.stats.unsubscriptions).toBe(2);
  expect(f.stats.frames + f.stats.timers).toBe(0);
});
test('SC28 terminal flushes latest data immediately, retains status across late chunks and clears on new execution', () => {
  const f = fixture();
  const seen: any[] = [];
  const off = f.store.subscribe('task', (s) => seen.push(s));
  f.emit('task', 'message', { id: 'a', type: 'text-delta', text: 'first', executionId: 'old' });
  f.emit('task', 'execution', { type: 'done' });
  expect(seen.at(-1).status).toBe('completed');
  expect(seen.at(-1).lines.at(-1).text).toBe('first');
  f.emit('task', 'message', { id: 'b', type: 'text-delta', text: ' last', executionId: 'old' });
  expect(seen).toHaveLength(1);
  f.fallback();
  expect(seen.at(-1).status).toBe('completed');
  expect(seen.at(-1).lines.at(-1).text).toBe('first last');
  f.emit('task', 'message', { id: 'c', type: 'text-delta', text: 'new', executionId: 'new' });
  f.flush();
  expect(seen.at(-1).status).toBe('running');
  off();
});
test('SC28 task switch/unmount discards pending visual work without cancelling the task', () => {
  const f = fixture();
  const seen: any[] = [];
  const off = f.store.subscribe('one', (s) => seen.push(s));
  f.emit('one', 'message', { id: 'a', type: 'text-delta', text: 'pending' });
  off();
  f.flush();
  f.fallback();
  expect(seen).toHaveLength(0);
  const next: any[] = [];
  const offNext = f.store.subscribe('two', (s) => next.push(s));
  f.emit('two', 'execution', { type: 'error', error: 'synthetic failure' });
  expect(next.at(-1).status).toBe('error');
  expect(next.at(-1).errorMessage).toBe('synthetic failure');
  expect(f.stats.subscriptions).toBe(4);
  offNext();
  expect(f.stats.unsubscriptions).toBe(4);
});
test('SC28 timeline merge is shared and explicit reset clears all observers', () => {
  const f = fixture();
  const a: any[] = [],
    b: any[] = [];
  const off = f.store.subscribe('task', (s) => a.push(s));
  const off2 = f.store.subscribe('task', (s) => b.push(s));
  expect(f.store.mergeTimeline('missing', { task: {}, messages: [] })).toBe(false);
  f.store.mergeTimeline('task', {
    task: { id: 'task', status: 'running' },
    messages: [],
    events: [{ id: 'e', type: 'tool-result', result: { ok: true }, toolName: 'fixture' }],
  });
  f.flush();
  expect(a[0]).toBe(b[0]);
  expect(a[0].lines).toHaveLength(1);
  f.store.reset('task');
  expect(a.at(-1).lines).toHaveLength(0);
  expect(b.at(-1).status).toBe('idle');
  off();
  off2();
});
test('SC28 repeated event IDs are not appended twice after text coalescence', () => {
  const f = fixture();
  const seen: any[] = [];
  const off = f.store.subscribe('task', (s) => seen.push(s));
  for (const event of [
    { id: 'one', type: 'text-delta', text: 'A' },
    { id: 'two', type: 'text-delta', text: 'B' },
    { id: 'two', type: 'text-delta', text: 'B' },
  ])
    f.emit('task', 'message', event);
  f.flush();
  expect(seen[0].lines.at(-1).text).toBe('AB');
  off();
});
test('SC28 a durable terminal timeline latches status while late message chunks still flush', () => {
  const f = fixture();
  const seen: any[] = [];
  const off = f.store.subscribe('task', (s) => seen.push(s));
  f.store.mergeTimeline('task', { task: { id: 'task', status: 'completed' }, messages: [] });
  f.flush();
  f.emit('task', 'message', { id: 'late', type: 'text-delta', text: 'durable trailing text', executionId: 'old' });
  f.flush();
  expect(seen.at(-1).status).toBe('completed');
  expect(seen.at(-1).lines.at(-1).text).toBe('durable trailing text');
  expect(f.stats.unsubscriptions).toBe(0);
  f.emit('task', 'message', { id: 'new', type: 'text-delta', text: 'next run', executionId: 'new' });
  f.flush();
  expect(seen.at(-1).status).toBe('running');
  off();
});

test('retired execution A cannot overwrite B text, cursor identity or terminal status', () => {
  const f = fixture(),
    seen: any[] = [];
  const off = f.store.subscribe('task', (s) => seen.push(s));
  f.emit('task', 'message', { id: 'A1', type: 'text-delta', text: 'A', executionId: 'A' });
  f.emit('task', 'execution', { type: 'step-start', executionId: 'B' });
  f.emit('task', 'message', { id: 'B1', type: 'text-delta', text: 'B', executionId: 'B' });
  f.flush();
  const current = seen.at(-1);
  f.emit('task', 'message', { id: 'A2', type: 'text-delta', text: 'STALE', executionId: 'A' });
  f.emit('task', 'execution', { type: 'done', executionId: 'A' });
  f.flush();
  expect(seen.at(-1)).toBe(current);
  expect(current.status).toBe('running');
  expect(JSON.stringify(current)).not.toContain('STALE');
  off();
});
