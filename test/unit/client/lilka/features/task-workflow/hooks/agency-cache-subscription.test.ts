import { expect, test } from 'bun:test';
import { appendLiveProgressLine } from '@/client/lilka/features/console/views/AgenciesView/LiveProgress/LiveProgress.helpers';
import { createAgencyCacheWriter, SharedAgencyCacheSubscription } from '@/client/lilka/features/task-workflow/hooks/agency-cache-subscription';
import { boundTaskCacheRows } from '@/client/lilka/features/task-workflow/hooks/task-cache-presentation';

test('SC36 local/cloud observers share one transport and owner switches without duplicate cache reduction', () => {
  const shared = new SharedAgencyCacheSubscription();
  let starts = 0,
    stops = 0,
    first = 0,
    second = 0;
  let receive: (event: unknown) => void = () => {};
  const start = (callback: typeof receive) => {
    starts++;
    receive = callback;
    return () => {
      stops++;
    };
  };
  const a = shared.subscribe('cloud:fixture', start, () => {
    first++;
  });
  const b = shared.subscribe('cloud:fixture', start, () => {
    second++;
  });
  receive({ type: 'task.updated' });
  expect(starts).toBe(1);
  expect([first, second]).toEqual([1, 0]);
  a();
  receive({});
  expect([first, second]).toEqual([1, 1]);
  expect(stops).toBe(0);
  b();
  expect(stops).toBe(1);
});
test('SC28/SC36 concurrent local/cloud flushes preserve other rows, terminal and pending owner handoff', () => {
  const frames = new Map<number, () => void>();
  let index = 0,
    writes = 0;
  let cache = [
    { id: 'local', status: 'running' },
    { id: 'cloud', status: 'running' },
  ];
  const options = {
    requestFrame: (callback: () => void) => {
      frames.set(++index, callback);
      return index;
    },
    cancelFrame: (id: number) => {
      frames.delete(id);
    },
    setFallback: () => 0,
    clearFallback: () => {},
  };
  const make = () =>
    createAgencyCacheWriter(
      () => cache,
      (tasks) => {
        cache = tasks;
        writes++;
      },
      (tasks, event: any) => tasks.map((task) => (task.id === event.id ? { ...task, status: event.status } : task)),
      options as any,
    );
  const local = make(),
    cloud = make();
  for (let n = 0; n < 1000; n++) local.receive({ id: 'local', status: n === 999 ? 'completed' : 'running' });
  cloud.receive({ id: 'cloud', status: 'failed' });
  expect(writes).toBe(0);
  for (const callback of [...frames.values()]) callback();
  expect(writes).toBe(2);
  expect(cache).toEqual([
    { id: 'local', status: 'completed' },
    { id: 'cloud', status: 'failed' },
  ]);
  local.receive({ id: 'local', status: 'cancelled' });
  local.dispose();
  expect(cache[0].status).toBe('cancelled');
  cloud.dispose();
});
test('SC36 cache and progress aggregate are byte bounded with explicit durable detail reference', () => {
  const rows = boundTaskCacheRows(
    Array.from({ length: 100 }, (_, n) => ({ id: String(n), input: 'input', output: '🔬'.repeat(100000), stepExecutions: [{ output: 'x'.repeat(100000) }] })),
  );
  expect(rows).toHaveLength(50);
  expect(Buffer.byteLength(JSON.stringify(rows))).toBeLessThan(1024 * 1024);
  expect((rows[0] as any).presentation.detailAvailable).toBe(true);
  let lines: any[] = [];
  for (let n = 0; n < 1000; n++)
    lines = appendLiveProgressLine(lines, { id: String(n), kind: 'tool-result', text: 'payload'.repeat(2000), payload: { output: 'x'.repeat(10000) } });
  expect(lines.length).toBeLessThanOrEqual(257);
  expect(Buffer.byteLength(JSON.stringify(lines))).toBeLessThan(256 * 1024);
  expect(lines[0].metadata.presentationDeferred).toBe(true);
});
