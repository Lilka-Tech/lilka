import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { batchCacheKey, getGitHead, recordBatchResult, shouldSkipBatch } from '../../scripts/lib/test-cache.mjs';

describe('test-cache', () => {
  let cacheDir: string;

  beforeEach(() => {
    cacheDir = mkdtempSync(join(tmpdir(), 'lilka-test-cache-'));
  });

  afterEach(() => {
    rmSync(cacheDir, { force: true, recursive: true });
  });

  it('builds a stable cache key from batch id, sorted files, and commit', () => {
    const batch = {
      id: 'pure:test/unit/client/foo',
      files: ['test/unit/client/foo/b.test.ts', 'test/unit/client/foo/a.test.ts'],
    };

    const first = batchCacheKey(batch, 'abc123');
    const second = batchCacheKey(batch, 'abc123');

    expect(first).toBe(second);
    expect(first).toHaveLength(64);
  });

  it('skips only green batches cached on the same commit', () => {
    const batch = {
      id: 'sqlite:test/unit/server/foo',
      files: ['test/unit/server/foo/bar.test.ts'],
    };
    const commit = getGitHead();

    expect(shouldSkipBatch(batch, cacheDir)).toBe(false);

    recordBatchResult(batch, 0, 42, cacheDir);
    expect(shouldSkipBatch(batch, cacheDir)).toBe(true);

    recordBatchResult(batch, 1, 99, cacheDir);
    expect(shouldSkipBatch(batch, cacheDir)).toBe(false);

    const key = batchCacheKey(batch, commit);
    const cached = JSON.parse(readFileSync(join(cacheDir, `${key}.json`), 'utf8'));
    expect(cached).toMatchObject({
      key,
      exitCode: 1,
      durationMs: 99,
      commit,
    });
  });
});
