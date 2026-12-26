import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import {
  moveProjectIdByOffset,
  readProjectOrder,
  reorderProjectIds,
  sortProjectsByOrder,
  subscribeProjectOrder,
  writeProjectOrder,
} from '@/client/lilka/lib/projectOrderStorage';

describe('projectOrderStorage', () => {
  const store = new Map<string, string>();
  const originalLocalStorage = globalThis.localStorage;

  beforeEach(() => {
    store.clear();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: originalLocalStorage,
    });
  });

  it('sorts projects by updatedAt desc by default and applies custom persisted order first', () => {
    const items = [
      { id: 'a', updatedAt: '2026-01-01T00:00:00Z' },
      { id: 'b', updatedAt: '2026-01-03T00:00:00Z' },
      { id: 'c', updatedAt: '2026-01-02T00:00:00Z' },
    ];

    expect(sortProjectsByOrder(items, []).map((p) => p.id)).toEqual(['b', 'c', 'a']);
    expect(sortProjectsByOrder(items, ['a', 'c']).map((p) => p.id)).toEqual(['a', 'c', 'b']);
  });

  it('reorders and moves ids cleanly and notifies subscribers', () => {
    const received: string[][] = [];
    const unsubscribe = subscribeProjectOrder((order) => received.push(order));

    const reordered = reorderProjectIds(['a', 'b', 'c'], 'c', 'a', 'before');
    expect(reordered).toEqual(['c', 'a', 'b']);

    const movedDown = moveProjectIdByOffset(reordered, 'c', 1);
    expect(movedDown).toEqual(['a', 'c', 'b']);

    writeProjectOrder(movedDown);
    expect(readProjectOrder()).toEqual(['a', 'c', 'b']);
    expect(received).toEqual([['a', 'c', 'b']]);

    unsubscribe();
  });
});
