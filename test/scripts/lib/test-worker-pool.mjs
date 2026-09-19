import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { recordBatchResult, shouldSkipBatch } from './test-cache.mjs';

/**
 * @param {string} batchId
 * @param {number} shardCount
 * @returns {number}
 */
export function batchShardIndex(batchId, shardCount) {
  if (shardCount <= 1) return 1;
  const hash = createHash('sha256').update(batchId).digest();
  return (hash.readUInt32BE(0) % shardCount) + 1;
}

/**
 * @param {Array<{ id: string }>} batches
 * @param {number} shardIndex
 * @param {number} shardCount
 */
export function filterBatchesByShard(batches, shardIndex, shardCount) {
  if (!Number.isFinite(shardCount) || shardCount <= 1) return batches;
  if (!Number.isFinite(shardIndex) || shardIndex < 1 || shardIndex > shardCount) {
    throw new Error(`Invalid shard configuration: index=${shardIndex} count=${shardCount}`);
  }
  return batches.filter((batch) => (batch.shard ?? batchShardIndex(batch.id, shardCount)) === shardIndex);
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 */
export function readShardConfig(env = process.env) {
  const shardCount = Math.max(1, Number.parseInt(env.LILKA_TEST_SHARD_COUNT ?? '1', 10));
  const shardIndex = Math.max(1, Number.parseInt(env.LILKA_TEST_SHARD_INDEX ?? '1', 10));
  return { shardIndex, shardCount };
}

/**
 * SQLite entity metadata is selected when modules load, before a test creates its database.
 * Keep the parent connection available for later PostgreSQL batches without leaking it into other tiers.
 * @param {{ tier?: string }} batch
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {NodeJS.ProcessEnv}
 */
export function batchEnvironment(batch, env = process.env) {
  const childEnv = { ...env };
  if (batch.tier !== 'postgres') delete childEnv.DATABASE_URL;
  return childEnv;
}

/**
 * @param {{ id: string, tier: string, concurrency: number, paths: string[] }} batch
 * @returns {Promise<{ exitCode: number, output: string }>}
 */
function spawnBatch(batch) {
  return new Promise((resolve, reject) => {
    const args = [
      'test/scripts/run-bounded-command.mjs',
      'bun',
      '--config=src/infrastructure/repo/bunfig.toml',
      'test',
      `--concurrency=${batch.concurrency}`,
      `--timeout=${process.env.LILKA_TEST_CASE_TIMEOUT_MS ?? 30000}`,
      ...batch.paths,
    ];

    const child = spawn(process.execPath, args, {
      cwd: process.cwd(),
      env: batchEnvironment(batch),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('error', reject);
    child.on('exit', (code, signal) => {
      resolve({
        exitCode: signal ? 1 : (code ?? 1),
        output: `${stdout}\n${stderr}`,
      });
    });
  });
}

/**
 * @param {{ id: string, tier: string, concurrency: number, paths: string[] }} batch
 * @returns {Promise<number>}
 */
async function runBatchWithRetry(batch) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const result = await spawnBatch(batch);
    const bunRuntimeCrash = result.output.includes('Bun has crashed') || result.output.includes('panic(main thread)');
    if (result.exitCode === 0 || !bunRuntimeCrash || attempt === 2) {
      if (result.exitCode !== 0) {
        process.stdout.write('\n');
        process.stdout.write(result.output);
      }
      return result.exitCode;
    }
    process.stdout.write(`\n[full-suite] Bun runtime crashed in ${batch.id}; retrying once.\n`);
  }

  return 1;
}

/**
 * @param {Array<{ id: string, tier: string, concurrency: number, paths: string[], files: string[] }>} batches
 * @param {{ startAt?: number, onProgress?: (completed: number, total: number, batch: { id: string }) => void }} [options]
 * @returns {Promise<{ passed: number, failed: boolean }>}
 */
export async function runBatchPool(batches, options = {}) {
  const maxWorkers = Math.max(1, Number.parseInt(process.env.LILKA_TEST_MAX_WORKERS ?? '4', 10));
  const startAt = Math.max(1, options.startAt ?? 1);
  const selected = batches.filter((_, index) => index + 1 >= startAt);

  let nextIndex = 0;
  let completed = 0;
  let passed = 0;
  let failed = false;

  async function worker() {
    while (!failed) {
      const current = nextIndex;
      nextIndex += 1;
      if (current >= selected.length) return;

      const batch = selected[current];
      options.onProgress?.(completed, selected.length, batch);

      if (shouldSkipBatch(batch)) {
        completed += 1;
        passed += 1;
        options.onProgress?.(completed, selected.length, batch);
        continue;
      }

      const started = performance.now();
      const exitCode = await runBatchWithRetry(batch);
      recordBatchResult(batch, exitCode, Math.round(performance.now() - started));

      completed += 1;
      if (exitCode === 0) {
        passed += 1;
      } else {
        failed = true;
      }
      options.onProgress?.(completed, selected.length, batch);
    }
  }

  await Promise.all(Array.from({ length: Math.min(maxWorkers, selected.length) }, () => worker()));
  return { passed, failed };
}

/**
 * Runs manifest batches with shard/start env configuration. Intended for Epic 3 Rust runner fallback.
 * @param {string} [manifestPath]
 * @returns {Promise<number>}
 */
export async function runManifestBatches(manifestPath = resolve('test/test-manifest.json')) {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const { shardIndex, shardCount } = readShardConfig();
  const batches = filterBatchesByShard(manifest.batches, shardIndex, shardCount);
  const startAt = Math.max(1, Number.parseInt(process.env.LILKA_FULL_SUITE_START ?? '1', 10));
  const { failed } = await runBatchPool(batches, { startAt });
  return failed ? 1 : 0;
}
