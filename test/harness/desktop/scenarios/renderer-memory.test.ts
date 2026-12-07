import { expect, test } from 'bun:test';
import { observeRendererMemory } from './renderer-memory.mjs';

test('records actual heap and DOM metrics without forcing GC and detaches observer', async () => {
  const calls: string[] = [];
  let detached = 0;
  const sample = await observeRendererMemory(undefined, {
    now: () => 'synthetic-clock',
    connect: async () => ({
      send: async (method: string) => {
        calls.push(method);
        return method === 'Runtime.getHeapUsage' ? { usedSize: 42, totalSize: 84, backingStorageSize: 7 } : { documents: 1, nodes: 23, jsEventListeners: 5 };
      },
      detach: async () => {
        detached++;
      },
    }),
  });
  expect(sample.status).toBe('available');
  expect(sample.heap.bytes).toEqual({ usedSize: 42, totalSize: 84, backingStorageSize: 7 });
  expect(sample.dom.nodes).toBe(23);
  expect(calls.sort()).toEqual(['Memory.getDOMCounters', 'Runtime.getHeapUsage']);
  expect(detached).toBe(1);
  expect(sample.physicalHeapOrLeakProof).toBe(false);
});
test('missing or failed APIs are unavailable rather than zero, and invalid counters are rejected', async () => {
  for (const value of [{}, { usedSize: -1, totalSize: 42 }]) {
    let detached = 0;
    const sample = await observeRendererMemory(undefined, {
      connect: async () => ({
        send: async (method: string) => {
          if (method === 'Memory.getDOMCounters') throw Error('not-supported');
          return value;
        },
        detach: async () => {
          detached++;
        },
      }),
    });
    expect(sample.status).not.toBe('available');
    expect(sample.heap?.bytes).toBeUndefined();
    expect(detached).toBe(1);
  }
  const unavailable = await observeRendererMemory(undefined, {
    connect: async () => {
      throw Error('noCDP');
    },
  });
  expect(unavailable.reason).toBe('noCDP');
});
test('session teardown failure stays visible even after successful sample', async () => {
  const value = await observeRendererMemory(undefined, {
    connect: async () => ({
      send: async (method: string) => (method === 'Runtime.getHeapUsage' ? { usedSize: 1, totalSize: 2 } : { documents: 1, nodes: 2, jsEventListeners: 3 }),
      detach: async () => {
        throw Error('detachfailed');
      },
    }),
  });
  expect(value.status).toBe('partial-unavailable');
  expect(value.sessionCleanupError).toBe('detachfailed');
});
