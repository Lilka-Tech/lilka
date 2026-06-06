import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import { homedir } from 'node:os';
import path from 'node:path';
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

async function waitForWatcher(): Promise<FakeWatcher> {
  for (let attempt = 0; attempt < 20; attempt++) {
    if (watcherInstances[0]) return watcherInstances[0];
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('Watcher was not created');
}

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
    const watcher = await waitForWatcher();
    watcher.emit('all', 'change', '/tmp/project/file.ts');
    const first = await firstPromise;

    expect(first.done).toBe(false);
    expect(first.value).toBe(true);
    expect(watchMock).toHaveBeenCalledWith('/tmp/project', {
      depth: 0,
      ignored: expect.any(RegExp),
      ignoreInitial: true,
      persistent: true,
    });

    const secondPromise = subscription.next();
    watcher.emit('all', 'change', '/tmp/project/other.ts');
    const second = await secondPromise;

    expect(second.done).toBe(false);
    expect(second.value).toBe(true);

    abortController.abort();
    await subscription.return(undefined);
  });

  test('expands home-relative paths before starting chokidar', async () => {
    const abortController = new AbortController();
    const subscription = adapter.subscribe('~/Documents', abortController.signal);
    void subscription.next();
    await waitForWatcher();

    expect(watchMock).toHaveBeenCalledWith(path.join(homedir(), 'Documents'), expect.objectContaining({ ignored: expect.any(RegExp) }));

    abortController.abort();
    await subscription.return(undefined);
  });

  test('does not limit depth when recursive watch is requested', async () => {
    const abortController = new AbortController();
    const subscription = adapter.subscribe('/tmp/project', abortController.signal, { recursive: true });
    void subscription.next();
    await waitForWatcher();

    expect(watchMock).toHaveBeenCalledWith(
      '/tmp/project',
      expect.not.objectContaining({
        depth: expect.any(Number),
      }),
    );

    abortController.abort();
    await subscription.return(undefined);
  });

  test('closes watcher when subscription signal is aborted while waiting', async () => {
    const abortController = new AbortController();
    const subscription = adapter.subscribe('/tmp/project', abortController.signal);
    void subscription.next();
    await waitForWatcher();

    abortController.abort();
    await subscription.return(undefined);

    expect(watcherInstances[0]?.close).toHaveBeenCalledTimes(1);
  });

  test('closes watcher when subscription signal is aborted after an event', async () => {
    const abortController = new AbortController();
    const subscription = adapter.subscribe('/tmp/project', abortController.signal);
    const firstPromise = subscription.next();
    const watcher = await waitForWatcher();
    watcher.emit('all', 'change', '/tmp/project/file.ts');
    await firstPromise;

    abortController.abort();
    await subscription.return(undefined);

    expect(watcherInstances[0]?.close).toHaveBeenCalledTimes(1);
  });
});
