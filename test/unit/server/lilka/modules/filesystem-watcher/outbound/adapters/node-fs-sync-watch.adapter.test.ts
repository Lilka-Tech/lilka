import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { NodeFsSyncWatchAdapter } from '@/server/lilka/triggers/outbound/filesystem-watcher/outbound/adapters/node-fs-sync-watch.adapter';

class FakeWatcher extends EventEmitter {
  readonly close = mock(() => undefined);
}

const watcherInstances: FakeWatcher[] = [];
const watchMock = mock(() => {
  const watcher = new FakeWatcher();
  watcherInstances.push(watcher);
  return watcher;
});

async function waitForWatcher(): Promise<FakeWatcher> {
  for (let attempt = 0; attempt < 20; attempt++) {
    if (watcherInstances[0]) return watcherInstances[0];
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('Watcher was not created');
}

describe('NodeFsSyncWatchAdapter', () => {
  let adapter: NodeFsSyncWatchAdapter;

  beforeEach(() => {
    watcherInstances.length = 0;
    watchMock.mockClear();
    adapter = new NodeFsSyncWatchAdapter();
    (adapter as any).watchSource = watchMock;
    (adapter as any).safeChangedPath = () => true;
  });

  test('yields the real changed absolute path instead of a bare boolean', async () => {
    const abortController = new AbortController();
    const subscription = adapter.subscribe('/tmp/project', abortController.signal, { recursive: true });
    const firstPromise = subscription.next();
    const watcher = await waitForWatcher();
    watcher.emit('change', 'change', 'src/foo.ts');
    const first = await firstPromise;

    expect(first.done).toBe(false);
    expect(first.value).toEqual([join('/tmp/project', 'src/foo.ts')]);

    abortController.abort();
    await subscription.return(undefined);
  });

  test('dedupes multiple events for the same path within one debounce window', async () => {
    const abortController = new AbortController();
    const subscription = adapter.subscribe('/tmp/project', abortController.signal, { recursive: true });
    const firstPromise = subscription.next();
    const watcher = await waitForWatcher();
    watcher.emit('change', 'change', 'src/foo.ts');
    watcher.emit('change', 'change', 'src/foo.ts');
    watcher.emit('change', 'rename', 'src/bar.ts');
    const first = await firstPromise;

    expect(first.done).toBe(false);
    expect(first.value).toHaveLength(2);
    expect(first.value).toEqual(expect.arrayContaining([join('/tmp/project', 'src/foo.ts'), join('/tmp/project', 'src/bar.ts')]));

    abortController.abort();
    await subscription.return(undefined);
  });

  test('falls back to an empty array (refresh everything) when the filename is unknown', async () => {
    const abortController = new AbortController();
    const subscription = adapter.subscribe('/tmp/project', abortController.signal, { recursive: true });
    const firstPromise = subscription.next();
    const watcher = await waitForWatcher();
    watcher.emit('change', 'change', null);
    const first = await firstPromise;

    expect(first.done).toBe(false);
    expect(first.value).toEqual([]);

    abortController.abort();
    await subscription.return(undefined);
  });

  test('emits a full-refresh sentinel for .git changes while ignoring node_modules', async () => {
    const abortController = new AbortController();
    const subscription = adapter.subscribe('/tmp/project', abortController.signal, { recursive: true });
    const firstPromise = subscription.next();
    const watcher = await waitForWatcher();
    watcher.emit('change', 'change', '.git/index');
    watcher.emit('change', 'change', 'node_modules/pkg/index.js');
    const first = await firstPromise;

    expect(first.value).toEqual([]);

    abortController.abort();
    await subscription.return(undefined);
  });

  test('starts a new empty batch after each yielded emission', async () => {
    const abortController = new AbortController();
    const subscription = adapter.subscribe('/tmp/project', abortController.signal, { recursive: true });
    const firstPromise = subscription.next();
    const watcher = await waitForWatcher();
    watcher.emit('change', 'change', 'src/foo.ts');
    await firstPromise;

    const secondPromise = subscription.next();
    watcher.emit('change', 'change', 'src/second.ts');
    const second = await secondPromise;

    expect(second.value).toEqual([join('/tmp/project', 'src/second.ts')]);

    abortController.abort();
    await subscription.return(undefined);
  });

  test('closes watcher when subscription signal is aborted while waiting', async () => {
    const abortController = new AbortController();
    const subscription = adapter.subscribe('/tmp/project', abortController.signal, { recursive: true });
    void subscription.next();
    await waitForWatcher();

    abortController.abort();
    await subscription.return(undefined);

    expect(watcherInstances[0]?.close).toHaveBeenCalledTimes(1);
  });
  test('shares identical roots and closes the OS stream immediately when a paused final observer aborts', async () => {
    const firstAbort = new AbortController();
    const secondAbort = new AbortController();
    const first = adapter.subscribe('/tmp/project', firstAbort.signal, { recursive: true });
    const firstNext = first.next();
    const second = adapter.subscribe('/tmp/project', secondAbort.signal, { recursive: true });
    const secondNext = second.next();
    const watcher = await waitForWatcher();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(watchMock).toHaveBeenCalledTimes(1);
    watcher.emit('change', 'change', 'file.ts');
    await Promise.all([firstNext, secondNext]);
    firstAbort.abort();
    expect(adapter.resourceSnapshot().nativeStreams).toBe(1);
    secondAbort.abort();
    expect(adapter.resourceSnapshot().nativeStreams).toBe(0);
    await first.return(undefined);
    await second.return(undefined);
    expect(watcher.close).toHaveBeenCalledTimes(1);
    expect(adapter.resourceSnapshot().pendingBytes).toBe(0);
  });

  test('bounded native bursts use the lossless full-refresh sentinel instead of retaining unlimited paths', async () => {
    const abort = new AbortController();
    const iterator = adapter.subscribe('/tmp/project', abort.signal, { recursive: true });
    const next = iterator.next();
    const watcher = await waitForWatcher();
    for (let index = 0; index < 2000; index++) watcher.emit('change', 'change', `src/${index}.ts`);
    expect(adapter.resourceSnapshot().pendingBytes).toBeLessThanOrEqual(256 * 1024);
    expect((await next).value).toEqual([]);
    abort.abort();
    await iterator.return(undefined);
    expect(adapter.resourceSnapshot().pendingBytes).toBe(0);
  });
});
