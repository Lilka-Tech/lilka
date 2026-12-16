import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const DEFAULT_CACHE_DIR = resolve('node_modules/.cache/lilka/test-cache');

/**
 * @param {string | undefined} override
 */
function resolveCacheDir(override) {
  if (override) return resolve(override);
  if (process.env.LILKA_TEST_CACHE_DIR) return resolve(process.env.LILKA_TEST_CACHE_DIR);
  return DEFAULT_CACHE_DIR;
}

/** @returns {string} */
export function getGitHead() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() || 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * @param {{ id: string, files: string[] }} batch
 * @param {string} [commit]
 * @returns {string}
 */
export function batchCacheKey(batch, commit = getGitHead()) {
  const payload = `${batch.id}\0${[...batch.files].sort().join('\0')}\0${commit}`;
  return createHash('sha256').update(payload).digest('hex');
}

/**
 * @param {{ id: string, files: string[] }} batch
 * @param {string} [cacheDir]
 * @returns {boolean}
 */
export function shouldSkipBatch(batch, cacheDir) {
  if (process.env.CI) return false;
  const commit = getGitHead();
  const key = batchCacheKey(batch, commit);
  const resolved = resolveCacheDir(cacheDir);
  const cachePath = join(resolved, `${key}.json`);

  try {
    const cached = JSON.parse(readFileSync(cachePath, 'utf8'));
    return cached.key === key && cached.commit === commit && cached.exitCode === 0;
  } catch {
    return false;
  }
}

/**
 * @param {{ id: string, files: string[] }} batch
 * @param {number} exitCode
 * @param {number} durationMs
 * @param {string} [cacheDir]
 */
export function recordBatchResult(batch, exitCode, durationMs, cacheDir) {
  const commit = getGitHead();
  const key = batchCacheKey(batch, commit);
  const resolved = resolveCacheDir(cacheDir);
  mkdirSync(resolved, { recursive: true });

  const entry = {
    key,
    exitCode,
    durationMs,
    commit,
    cachedAt: new Date().toISOString(),
  };

  writeFileSync(join(resolved, `${key}.json`), `${JSON.stringify(entry, null, 2)}\n`, 'utf8');
}
