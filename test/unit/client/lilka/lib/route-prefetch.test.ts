import { expect, test } from 'bun:test';
import { prefetchRouteChunk, prefetchRouteChunksIdle, routeChunkLoaders } from '@/client/lilka/lib/routePrefetch';

test('idle prefetch evaluates one chunk at a time, shares intent requests and cancels remaining work', async () => {
  const oldRequest = (globalThis as any).requestIdleCallback;
  const oldCancel = (globalThis as any).cancelIdleCallback;
  const originalLogs = routeChunkLoaders.logs;
  const originalSettings = routeChunkLoaders.settings;
  const jobs: Array<() => void> = [];
  let logs = 0;
  let settings = 0;
  let complete: (() => void) | undefined;
  (globalThis as any).requestIdleCallback = (cb: () => void) => (jobs.push(cb), jobs.length);
  (globalThis as any).cancelIdleCallback = () => {};
  (routeChunkLoaders as any).logs = () => {
    logs++;
    return new Promise((resolve) => {
      complete = () => resolve({ default: () => null });
    });
  };
  (routeChunkLoaders as any).settings = async () => {
    settings++;
    return { default: () => null };
  };
  try {
    const handle = prefetchRouteChunksIdle(['logs', 'settings']);
    expect(jobs).toHaveLength(1);
    jobs[0]();
    await Promise.resolve();
    expect(logs).toBe(1);
    const same = prefetchRouteChunk('logs');
    expect(jobs).toHaveLength(1);
    complete?.();
    await same;
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(jobs).toHaveLength(2);
    handle.cancel();
    jobs[1]();
    await Promise.resolve();
    expect(settings).toBe(0);
  } finally {
    (globalThis as any).requestIdleCallback = oldRequest;
    (globalThis as any).cancelIdleCallback = oldCancel;
    (routeChunkLoaders as any).logs = originalLogs;
    (routeChunkLoaders as any).settings = originalSettings;
  }
});
