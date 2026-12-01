import { describe, expect, it } from 'bun:test';
import { createStreamUpdateScheduler } from '@/client/lilka/utils/stream-update-scheduler';

describe('createStreamUpdateScheduler', () => {
  it('commits the newest stream snapshot through the timer when animation frames are suspended', () => {
    const commits: string[] = [];
    let frameCallback: FrameRequestCallback | undefined;
    let fallbackCallback: (() => void) | undefined;
    const cancelledFrames: number[] = [];

    const scheduler = createStreamUpdateScheduler((value: string) => commits.push(value), {
      requestFrame: (callback) => {
        frameCallback = callback;
        return 7;
      },
      cancelFrame: (id) => cancelledFrames.push(id),
      setFallback: (callback) => {
        fallbackCallback = callback;
        return 9 as unknown as ReturnType<typeof setTimeout>;
      },
      clearFallback: () => {},
    });

    scheduler.schedule('first token');
    scheduler.schedule('latest token');
    fallbackCallback?.();

    expect(commits).toEqual(['latest token']);
    expect(cancelledFrames).toEqual([7]);
    frameCallback?.(0);
    expect(commits).toEqual(['latest token']);
  });

  it('cancels pending visual work when a stream settles', () => {
    const commits: string[] = [];
    const cancelledFrames: number[] = [];
    const clearedFallbacks: Array<ReturnType<typeof setTimeout>> = [];
    let fallbackCallback: (() => void) | undefined;
    const scheduler = createStreamUpdateScheduler((value: string) => commits.push(value), {
      requestFrame: () => 3,
      cancelFrame: (id) => cancelledFrames.push(id),
      setFallback: (callback) => {
        fallbackCallback = callback;
        return 4 as unknown as ReturnType<typeof setTimeout>;
      },
      clearFallback: (id) => clearedFallbacks.push(id),
    });

    scheduler.schedule('stale');
    scheduler.cancel();
    fallbackCallback?.();

    expect(commits).toEqual([]);
    expect(cancelledFrames).toEqual([3]);
    expect(clearedFallbacks).toEqual([4]);
  });
});

it('derives only the newest snapshot at flush and never evaluates cancelled work', () => {
  let frame: FrameRequestCallback | undefined;
  let derivations = 0;
  const commits: number[] = [];
  const scheduler = createStreamUpdateScheduler<number>((value) => commits.push(value), {
    requestFrame: (cb) => {
      frame = cb;
      return 1;
    },
    cancelFrame: () => {},
    setFallback: () => 1 as any,
    clearFallback: () => {},
  });
  for (let i = 0; i < 10000; i++)
    scheduler.scheduleLazy(() => {
      derivations++;
      return i;
    });
  expect(derivations).toBe(0);
  frame?.(0);
  expect(derivations).toBe(1);
  expect(commits).toEqual([9999]);
  scheduler.scheduleLazy(() => {
    derivations++;
    return -1;
  });
  scheduler.cancel();
  frame?.(0);
  expect(derivations).toBe(1);
  expect(commits).toEqual([9999]);
});
it('an immediate value supersedes a pending reader and fallback flush runs once', () => {
  let frame: FrameRequestCallback | undefined;
  let fallback: (() => void) | undefined;
  let reads = 0;
  const commits: number[] = [];
  const scheduler = createStreamUpdateScheduler<number>((value) => commits.push(value), {
    requestFrame: (cb) => {
      frame = cb;
      return 1;
    },
    cancelFrame: () => {},
    setFallback: (cb) => {
      fallback = cb;
      return 1 as any;
    },
    clearFallback: () => {},
  });
  scheduler.scheduleLazy(() => {
    reads++;
    return 1;
  });
  scheduler.schedule(2);
  fallback?.();
  frame?.(0);
  expect(reads).toBe(0);
  expect(commits).toEqual([2]);
});
