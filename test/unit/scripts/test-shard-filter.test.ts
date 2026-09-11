import { describe, expect, it } from 'bun:test';
import { batchShardIndex, filterBatchesByShard } from '../../scripts/lib/test-worker-pool.mjs';

const batches = [
  { id: 'pure:test/unit/client/a', files: ['test/unit/client/a/one.test.ts'] },
  { id: 'pure:test/unit/client/b', files: ['test/unit/client/b/two.test.ts'] },
  { id: 'sqlite:test/unit/server/c', files: ['test/unit/server/c/three.test.ts'] },
  { id: 'native-history:test/integration/server/lilka/history-x.test.ts', files: ['test/integration/server/lilka/history-x.test.ts'] },
];

describe('shard filtering', () => {
  it('returns shard index in the 1-based range', () => {
    for (const batch of batches) {
      const shard = batchShardIndex(batch.id, 4);
      expect(shard).toBeGreaterThanOrEqual(1);
      expect(shard).toBeLessThanOrEqual(4);
    }
  });

  it('assigns batches deterministically across shards', () => {
    const first = filterBatchesByShard(batches, 1, 4).map((batch) => batch.id);
    const second = filterBatchesByShard(batches, 1, 4).map((batch) => batch.id);

    expect(first).toEqual(second);
    expect(filterBatchesByShard(batches, 1, 1)).toEqual(batches);
  });

  it('partitions all batches without overlap across four shards', () => {
    const assigned = new Map<string, number>();

    for (let shard = 1; shard <= 4; shard += 1) {
      for (const batch of filterBatchesByShard(batches, shard, 4)) {
        expect(assigned.has(batch.id)).toBe(false);
        assigned.set(batch.id, shard);
      }
    }

    expect(assigned.size).toBe(batches.length);
  });
});
