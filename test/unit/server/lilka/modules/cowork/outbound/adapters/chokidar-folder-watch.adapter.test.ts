import { beforeEach, describe, expect, mock, test } from 'bun:test';
import * as chokidar from 'chokidar';
import { PinoLogger } from 'nestjs-pino';
import { ChokidarFolderWatchAdapter } from '@/server/lilka/cowork/outbound/adapters/chokidar-folder-watch.adapter';

type WatchHandler = (...args: unknown[]) => void;

class FakeWatcher {
  readonly close = mock(async () => undefined);
  private readonly handlers = new Map<string, WatchHandler[]>();

  on(eventName: string, handler: WatchHandler): FakeWatcher {
    const handlers = this.handlers.get(eventName) ?? [];
    handlers.push(handler);
    this.handlers.set(eventName, handlers);
    return this;
  }

  emit(eventName: string, ...args: unknown[]): void {
    for (const handler of this.handlers.get(eventName) ?? []) {
      handler(...args);
    }
  }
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

describe('ChokidarFolderWatchAdapter', () => {
  let logger: PinoLogger;
  let fileValidation: { validatePath: ReturnType<typeof mock> };
  let adapter: ChokidarFolderWatchAdapter;

  beforeEach(() => {
    watcherInstances.length = 0;
    watchMock.mockClear();
    logger = {
      info: mock(),
      error: mock(),
      warn: mock(),
      debug: mock(),
      trace: mock(),
    } as unknown as PinoLogger;
    fileValidation = {
      validatePath: mock((path: string) => path),
    };
    adapter = new ChokidarFolderWatchAdapter(logger, fileValidation as any);
  });

  test('shares a single watcher across subscribers and closes after the last subscriber leaves', async () => {
    const first = adapter.subscribe('/tmp/folder');
    const second = adapter.subscribe('/tmp/folder');

    const firstNext = first.next();
    const secondNext = second.next();

    expect(watchMock).toHaveBeenCalledTimes(1);
    expect((chokidar.watch as any).mock.calls[0][0]).toBe('/tmp/folder');
    expect((chokidar.watch as any).mock.calls[0][1]).toMatchObject({ depth: 0, ignoreInitial: true, usePolling: false });

    watcherInstances[0].emit('all', 'add', '/tmp/folder/a.txt');
    watcherInstances[0].emit('all', 'change', '/tmp/folder/a.txt');

    const firstEvent = await nextWithTimeout(firstNext);
    const secondEvent = await nextWithTimeout(secondNext);
    expect(firstEvent.value).toMatchObject({ path: '/tmp/folder', version: 1, eventCount: 2 });
    expect(secondEvent.value).toMatchObject({ path: '/tmp/folder', version: 1, eventCount: 2 });

    await first.return(undefined as any);
    expect(watcherInstances[0].close).not.toHaveBeenCalled();

    await second.return(undefined as any);
    expect(watcherInstances[0].close).toHaveBeenCalledTimes(1);
  });

  test('closes a watcher even when the subscriber leaves before any event arrives', async () => {
    const subscription = adapter.subscribe('/tmp/folder');
    const pending = subscription.next();

    await subscription.return(undefined as any);
    const result = await nextWithTimeout(pending);

    expect(result.done).toBe(true);
    expect(watcherInstances[0].close).toHaveBeenCalledTimes(1);
  });
});

async function nextWithTimeout<T>(promise: Promise<IteratorResult<T>>): Promise<IteratorResult<T>> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<IteratorResult<T>>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Timed out waiting for folder watch event')), 300);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}
