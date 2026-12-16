import { afterEach, describe, expect, it, test } from 'bun:test';
import { onIdle, prefetchRouteChunk, prefetchRouteChunksIdle, routeChunkLoaders } from '@/client/lilka/lib/routePrefetch';

describe('routePrefetch', () => {
  const globalRef = globalThis as {
    requestIdleCallback?: unknown;
    cancelIdleCallback?: unknown;
  };
  const originalRic = globalRef.requestIdleCallback;
  const originalCic = globalRef.cancelIdleCallback;

  afterEach(() => {
    globalRef.requestIdleCallback = originalRic;
    globalRef.cancelIdleCallback = originalCic;
  });

  test('idle prefetch evaluates one chunk at a time, shares intent requests and cancels remaining work', async () => {
    const originalLogs = routeChunkLoaders.logs;
    const originalSettings = routeChunkLoaders.settings;
    const jobs: Array<() => void> = [];
    let logs = 0;
    let settings = 0;
    let complete: (() => void) | undefined;
    globalRef.requestIdleCallback = (cb: () => void) => (jobs.push(cb), jobs.length);
    globalRef.cancelIdleCallback = () => {};
    (routeChunkLoaders as Record<string, unknown>).logs = () => {
      logs++;
      return new Promise((resolve) => {
        complete = () => resolve({ default: () => null });
      });
    };
    (routeChunkLoaders as Record<string, unknown>).settings = async () => {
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
      (routeChunkLoaders as Record<string, unknown>).logs = originalLogs;
      (routeChunkLoaders as Record<string, unknown>).settings = originalSettings;
    }
  });

  it('runs the callback via the setTimeout fallback when requestIdleCallback is absent', async () => {
    globalRef.requestIdleCallback = undefined;
    globalRef.cancelIdleCallback = undefined;

    let ran = false;
    onIdle(() => {
      ran = true;
    });

    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(ran).toBe(true);
  });

  it('cancel() prevents the fallback callback from running', async () => {
    globalRef.requestIdleCallback = undefined;
    globalRef.cancelIdleCallback = undefined;

    let ran = false;
    const handle = onIdle(() => {
      ran = true;
    });
    handle.cancel();

    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(ran).toBe(false);
  });

  it('uses requestIdleCallback when available and cancels through cancelIdleCallback', () => {
    let scheduled: (() => void) | null = null;
    let cancelledId: number | null = null;
    globalRef.requestIdleCallback = (cb: () => void) => {
      scheduled = cb;
      return 42;
    };
    globalRef.cancelIdleCallback = (id: number) => {
      cancelledId = id;
    };

    let ran = false;
    const handle = onIdle(() => {
      ran = true;
    });
    expect(typeof scheduled).toBe('function');

    handle.cancel();
    expect(cancelledId).toBe(42);

    scheduled?.();
    expect(ran).toBe(true);
  });
});
