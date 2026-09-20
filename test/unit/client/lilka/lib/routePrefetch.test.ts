import { afterEach, describe, expect, it } from 'bun:test';
import { onIdle } from '@/client/lilka/lib/routePrefetch';

/**
 * The prefetch chunk loaders resolve real (heavy) feature modules, so they are
 * exercised end-to-end by the workspace lifecycle/DOM tests. Here we cover the
 * scheduling primitive that the whole prefetch strategy relies on: `onIdle`
 * must run the callback and its returned handle must cancel a pending run.
 */
describe('routePrefetch.onIdle', () => {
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

    // Even if a stale idle callback fires after cancel, nothing else is scheduled.
    scheduled?.();
    expect(ran).toBe(true);
  });
});
