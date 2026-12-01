import { expect, test } from 'bun:test';
import { SharedGenerationActivityManager } from '@/client/lilka/hooks/shared-generation-activity.manager';

const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
function clock() {
  let now = 0;
  let next = 0;
  const timers = new Map<number, { at: number; callback: () => void }>();
  return {
    setTimer: ((callback: () => void, ms: number) => {
      const id = ++next;
      timers.set(id, { at: now + ms, callback });
      return id;
    }) as any,
    clearTimer: ((id: number) => timers.delete(id)) as any,
    get count() {
      return timers.size;
    },
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        now = due[1].at;
        timers.delete(due[0]);
        due[1].callback();
        await flush();
      }
      now = end;
      await flush();
    },
  };
}
test('zero empty polling and one shared idle source; unchanged snapshots do not notify', async () => {
  const time = clock();
  const requests: string[][] = [];
  const manager = new SharedGenerationActivityManager(
    async (ids) => {
      requests.push(ids);
      return [];
    },
    { ...time, visible: () => true },
  );
  const empty = manager.subscribe([], () => {
    throw new Error('EMPTY_SUBSCRIBED');
  });
  await flush();
  await time.advance(60000);
  expect(requests).toHaveLength(0);
  empty();
  let renders = 0;
  const a = manager.subscribe(['a', 'b'], () => renders++);
  const b = manager.subscribe(['b', 'a'], () => renders++);
  await flush();
  expect(requests).toEqual([['a', 'b']]);
  expect(renders).toBe(0);
  await time.advance(60000);
  expect(requests).toHaveLength(5);
  expect(renders).toBe(0);
  a();
  b();
  expect(time.count).toBe(0);
});
test('hidden stops activity reads and resume reconciles with failures preserving confirmed state', async () => {
  const time = clock();
  let visible = true;
  let active = ['a'];
  let fail = false;
  const values: string[][] = [];
  const manager = new SharedGenerationActivityManager(
    async () => {
      if (fail) throw new Error('TRANSIENT');
      return active;
    },
    { ...time, visible: () => visible },
  );
  const stop = manager.subscribe(['a'], (ids) => values.push([...ids]));
  await flush();
  expect(values).toEqual([['a']]);
  visible = false;
  manager.refresh();
  await time.advance(60000);
  expect(manager.stats.requests).toBe(1);
  active = [];
  fail = true;
  visible = true;
  manager.refresh();
  await flush();
  expect(values).toEqual([['a']]);
  fail = false;
  manager.refresh();
  await flush();
  expect(values.at(-1)).toEqual([]);
  stop();
  expect(time.count).toBe(0);
});
test('batches IDs within the real 500-ID contract and a local hint coalesces observers', async () => {
  const time = clock();
  let result = ['id-1'];
  const requests: string[][] = [];
  const manager = new SharedGenerationActivityManager(
    async (ids) => {
      requests.push(ids);
      return result.filter((id) => ids.includes(id));
    },
    { ...time, visible: () => true },
  );
  const ids = Array.from({ length: 1001 }, (_, i) => `id-${i}`);
  const stop = manager.subscribe(ids, () => {});
  await flush();
  expect(requests.map((x) => x.length)).toEqual([500, 500, 1]);
  result = [];
  manager.hint('id-1');
  manager.hint('id-1');
  await flush();
  expect(requests).toHaveLength(6);
  manager.hint('other');
  await flush();
  expect(requests).toHaveLength(6);
  stop();
});
test('late responses after hiding never publish completion and retired IDs do not keep fast polling', async () => {
  const time = clock();
  let visible = true;
  let resolve: ((ids: string[]) => void) | undefined;
  let deferred = false;
  const values: string[][] = [];
  const manager = new SharedGenerationActivityManager(
    async () =>
      deferred
        ? new Promise<string[]>((done) => {
            resolve = done;
          })
        : ['a'],
    { ...time, visible: () => visible },
  );
  let stop = manager.subscribe(['a'], (ids) => values.push([...ids]));
  await flush();
  deferred = true;
  manager.refresh();
  await flush();
  visible = false;
  manager.refresh();
  resolve?.([]);
  await flush();
  expect(values.at(-1)).toEqual(['a']);
  stop();
  visible = true;
  deferred = false;
  stop = manager.subscribe(['b'], () => {});
  await flush();
  const before = manager.stats.requests;
  await time.advance(6000);
  expect(manager.stats.requests).toBe(before);
  stop();
});

test('final unsubscribe clears scope data, aborts pending read and ignores its late reply', async () => {
  const time = clock();
  let resolve: ((ids: string[]) => void) | undefined;
  let signal: AbortSignal | undefined;
  const manager = new SharedGenerationActivityManager(
    async (_ids, s) => {
      signal = s;
      return new Promise<string[]>((done) => {
        resolve = done;
      });
    },
    { ...time, visible: () => true },
  );
  let notifications = 0;
  const stop = manager.subscribe(['old'], () => notifications++);
  await flush();
  stop();
  expect(signal?.aborted).toBe(true);
  expect(manager.inspect()).toMatchObject({
    observers: 0,
    activeIds: 0,
    timers: 0,
  });
  resolve?.(['old']);
  await flush();
  expect(notifications).toBe(0);
  expect(manager.inspect()).toEqual({
    observers: 0,
    activeIds: 0,
    timers: 0,
    inFlight: false,
  });
});
