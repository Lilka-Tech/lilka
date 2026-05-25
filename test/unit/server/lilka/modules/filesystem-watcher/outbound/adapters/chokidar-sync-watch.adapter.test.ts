import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { ChokidarSyncWatchAdapter } from '@/server/lilka/filesystem-watcher/outbound/adapters/chokidar-sync-watch.adapter';

class FakeWatcher extends EventEmitter {
  readonly close = mock(async () => undefined);
}

const watcherInstances: FakeWatcher[] = [];
const watchMock = mock(() => {
  const watcher = new FakeWatcher();
  watcherInstances.push(watcher);
  return watcher;
});

mock.module('chokidar', () => ({
  watch: watchMock,
}));

describe('ChokidarSyncWatchAdapter', () => {
  let adapter: ChokidarSyncWatchAdapter;

  beforeEach(() => {
    watcherInstances.length = 0;
    watchMock.mockClear();
    adapter = new ChokidarSyncWatchAdapter();
  });

  test('emits changed notification when chokidar fires an event', async () => {
    const abortController = new AbortController();
    const subscription = adapter.subscribe('/tmp/project', abortController.signal);
    const firstPromise = subscription.next();
    watcherInstances[0]?.emit('all', 'change', '/tmp/project/file.ts');
    const first = await firstPromise;

    expect(first.done).toBe(false);
    expect(first.value).toBe(true);
    expect(watchMock).toHaveBeenCalledWith('/tmp/project', {
      ignoreInitial: true,
      persistent: true,
    });

    const secondPromise = subscription.next();
    watcherInstances[0]?.emit('all', 'change', '/tmp/project/other.ts');
    const second = await secondPromise;

    expect(second.done).toBe(false);
    expect(second.value).toBe(true);

    abortController.abort();
    await subscription.return(undefined);
  });

  test('closes watcher when subscription signal is aborted while waiting', async () => {
    const abortController = new AbortController();
    const subscription = adapter.subscribe('/tmp/project', abortController.signal);
    void subscription.next();

    abortController.abort();
    await subscription.return(undefined);

    expect(watcherInstances[0]?.close).toHaveBeenCalledTimes(1);
  });

  test('closes watcher when subscription signal is aborted after an event', async () => {
    const abortController = new AbortController();
    const subscription = adapter.subscribe('/tmp/project', abortController.signal);
    const firstPromise = subscription.next();
    watcherInstances[0]?.emit('all', 'change', '/tmp/project/file.ts');
    await firstPromise;

    abortController.abort();
    await subscription.return(undefined);

    expect(watcherInstances[0]?.close).toHaveBeenCalledTimes(1);
  });
});
