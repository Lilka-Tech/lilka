import { expect, test } from 'bun:test';
import { assignShards } from '../../../src/infrastructure/repo/scripts/ci/balance-shards.mjs';

test('balances known durations and assigns every batch once', () => {
  const batches = ['a', 'b', 'c', 'd', 'new'].map((id) => ({ id }));
  const durations = { a: 100, b: 90, c: 10, d: 10 };
  const result = assignShards(batches, durations, 2);
  expect(result).toHaveLength(5);
  expect(new Set(result.map((b) => b.id)).size).toBe(5);
  expect(result.every((b) => b.shard >= 1 && b.shard <= 2)).toBe(true);
  expect(result.find((b) => b.id === 'a')?.shard).not.toBe(result.find((b) => b.id === 'b')?.shard);
  expect(assignShards([...batches].reverse(), durations, 2).sort((a, b) => a.id.localeCompare(b.id))).toEqual(result);
});
