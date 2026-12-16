import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assignShards } from '../../src/infrastructure/repo/scripts/ci/balance-shards.mjs';
import { writeTestManifest } from './generate-test-manifest.mjs';
import { collectTestFiles } from './lib/test-scan.mjs';
import { filterBatchesByShard, readShardConfig, runBatchPool } from './lib/test-worker-pool.mjs';

// Bun 1.4.2 does not apply this custom config's timeout to spawned tests.
// Pass the existing budget explicitly; individual test budgets still take precedence.
const testTimeout = Bun.TOML.parse(readFileSync('src/infrastructure/repo/configs/bunfig.toml', 'utf8')).test.timeout;
if (!Number.isSafeInteger(testTimeout) || testTimeout <= 0) throw new Error('Invalid configured test timeout');
process.env.LILKA_TEST_CASE_TIMEOUT_MS = String(testTimeout);

const MANIFEST_PATH = resolve('test/test-manifest.json');
const TEST_RUNNER_BINARY = resolve('output/native/test-runner/release', process.platform === 'win32' ? 'lilka-test-runner.exe' : 'lilka-test-runner');

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    cwd: process.cwd(),
    env: process.env,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function shouldUseRustRunner() {
  if (process.env.LILKA_TEST_RUNNER === 'node') return false;
  if (process.env.LILKA_TEST_RUNNER === 'rust') return true;
  return existsSync(TEST_RUNNER_BINARY);
}

function ensureRustRunner() {
  if (!existsSync(TEST_RUNNER_BINARY)) {
    run('bun', ['run', 'build:test-runner']);
  }
}

function runRustBatches(manifestToRun = selectedManifest) {
  ensureRustRunner();
  mkdirSync('reports/test', { recursive: true });
  const selectedPath = resolve('reports/test/selected-manifest.json');
  // Subsets (e.g. the serial timing pass) must carry consistent inventory counts.
  const normalized = {
    ...manifestToRun,
    totalBatches: manifestToRun.batches.length,
    totalFiles: manifestToRun.batches.flatMap((batch) => batch.files).length,
  };
  writeFileSync(selectedPath, JSON.stringify(normalized));
  run(TEST_RUNNER_BINARY, ['--manifest', selectedPath, 'verify-coverage']);
  run(TEST_RUNNER_BINARY, ['--manifest', selectedPath, 'run']);
}

// Reports are evidence from this invocation, never reusable test outcomes.
for (const directory of ['reports/test/coverage', 'reports/test/cases']) rmSync(directory, { recursive: true, force: true });
const nativeBuild = spawnSync(process.execPath, ['test/scripts/run-bounded-command.mjs', 'bun', 'run', 'build:harness-fs'], { stdio: 'inherit' });
if (nativeBuild.error) throw nativeBuild.error;
if (nativeBuild.status !== 0) process.exit(nativeBuild.status ?? 1);

if (process.env.LILKA_TEST_SKIP_NATIVE !== 'true') {
  const nativeTests = spawnSync(
    process.execPath,
    [
      'test/scripts/run-bounded-command.mjs',
      'cargo',
      'test',
      '--locked',
      '--manifest-path',
      'src/infrastructure/native/harness-fs/Cargo.toml',
      '--target-dir',
      'output/native/harness-fs',
    ],
    { stdio: 'inherit' },
  );
  if (nativeTests.error) throw nativeTests.error;
  if (nativeTests.status !== 0) process.exit(nativeTests.status ?? 1);
}

function loadManifest() {
  if (process.env.LILKA_REGENERATE_MANIFEST === 'true' || !existsSync(MANIFEST_PATH)) {
    console.log('[full-suite] Generating test manifest…');
    return writeTestManifest();
  }

  return JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
}

const scannedFiles = collectTestFiles();
const manifest = loadManifest();
const manifestFiles = [...new Set(manifest.batches.flatMap((batch) => batch.files))].sort();

if (manifestFiles.length !== scannedFiles.length || manifestFiles.some((file, index) => file !== scannedFiles[index])) {
  console.error('[full-suite] Manifest is stale or incomplete; regenerate with `bun run test:manifest` or set LILKA_REGENERATE_MANIFEST=true.');
  process.exit(1);
}

const { shardIndex, shardCount } = readShardConfig();
const mediaTests = new Set(JSON.parse(readFileSync('src/infrastructure/repo/scripts/ci/media-tests.json', 'utf8')));
// OS filesystem-event timing is unstable while other suites saturate the watcher;
// these run in their own dedicated job when native coverage is enabled.
const nativeTimingTests = new Set([
  'test/unit/server/lilka/modules/filesystem-watcher/outbound/adapters/chokidar-persistent-watch.adapter.test.ts',
  'test/unit/server/lilka/modules/filesystem-watcher/outbound/adapters/native-watch-fixture.test.ts',
]);
const requirePostgres = process.env.LILKA_REQUIRE_POSTGRES === 'true';
const hasPostgresUrl = Boolean(process.env.DATABASE_URL?.trim());
if (requirePostgres && !hasPostgresUrl) {
  console.error('[full-suite] LILKA_REQUIRE_POSTGRES=true requires DATABASE_URL to be set.');
  process.exit(1);
}
const autoExcludePostgres = !hasPostgresUrl && process.env.LILKA_TEST_EXCLUDE_POSTGRES !== 'false';
if (autoExcludePostgres && process.env.LILKA_TEST_EXCLUDE_POSTGRES !== 'true') {
  console.log('[full-suite] DATABASE_URL is not set — excluding postgres tier (set DATABASE_URL or LILKA_REQUIRE_POSTGRES=true to run PostgreSQL suites).');
}
const excludedByTier = (batch) => (process.env.LILKA_TEST_EXCLUDE_POSTGRES === 'true' || autoExcludePostgres) && batch.tier === 'postgres';
const excludedByMedia = (batch) => process.env.LILKA_TEST_EXCLUDE_MEDIA === 'true' && batch.files.some((file) => mediaTests.has(file));
const excludedByNativeTiming = (batch) => process.env.LILKA_TEST_SKIP_NATIVE === 'true' && batch.files.some((file) => nativeTimingTests.has(file));
const batchSelected = (batch) => !excludedByTier(batch) && !excludedByMedia(batch) && !excludedByNativeTiming(batch);
const selectedManifest = {
  ...manifest,
  batches: manifest.batches.filter(batchSelected),
};
selectedManifest.batches = assignShards(selectedManifest.batches, JSON.parse(readFileSync('test/fixtures/ci/batch-durations.json', 'utf8')), shardCount);
selectedManifest.totalBatches = selectedManifest.batches.length;
selectedManifest.totalFiles = selectedManifest.batches.flatMap((batch) => batch.files).length;
const batches = filterBatchesByShard(selectedManifest.batches, shardIndex, shardCount);
const isNativeTimingBatch = (batch) => batch.files.some((file) => nativeTimingTests.has(file));
// OS filesystem-event timing is unstable while other suites saturate the watcher:
// run these alone after the parallel suite instead of alongside it.
const serialBatches = process.env.LILKA_TEST_SKIP_NATIVE === 'true' ? [] : batches.filter(isNativeTimingBatch);
const parallelBatches = batches.filter((batch) => !serialBatches.includes(batch));
const startAt = Math.max(1, Number.parseInt(process.env.LILKA_FULL_SUITE_START ?? '1', 10));

if (shardCount > 1) {
  console.log(`[full-suite] Shard ${shardIndex}/${shardCount} (${batches.length}/${manifest.totalBatches} batches).`);
}

if (shouldUseRustRunner()) {
  runRustBatches({ ...selectedManifest, batches: parallelBatches });
  if (serialBatches.length) {
    console.log(`[full-suite] Running ${serialBatches.length} timing-sensitive batches serially.`);
    runRustBatches({ ...selectedManifest, batches: serialBatches });
  }
} else {
  let progressBatchId = '';
  const { passed, failed } = await runBatchPool(parallelBatches, {
    startAt,
    onProgress: (completed, total, batch) => {
      progressBatchId = batch.id;
      process.stdout.write(`\r[full-suite] ${completed}/${total} ${progressBatchId}`.padEnd(140));
    },
  });

  if (failed) {
    process.stdout.write('\n');
    process.exit(1);
  }

  if (serialBatches.length) {
    const serial = await runBatchPool(serialBatches, { maxWorkers: 1 });
    if (serial.failed) process.exit(1);
  }

  console.log(`\n[full-suite] ${passed}/${Math.max(0, parallelBatches.length - (startAt - 1))} batches passed.`);
}

if (process.env.LILKA_TEST_RUN_MUTATION !== 'true' || process.env.LILKA_TEST_STAGE === 'sharded-only') {
  console.log('[full-suite] Mutation testing runs on demand (`bun run test:mutation` or LILKA_TEST_RUN_MUTATION=true).');
} else {
  console.log('[full-suite] Running mutation suite…');
  const mutation = spawnSync(process.execPath, ['test/scripts/run-mutation-suite.mjs'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      LILKA_TEST_MAX_RSS_MIB: process.env.LILKA_TEST_MAX_RSS_MIB ?? '4096',
      LILKA_TEST_TIMEOUT_MS: process.env.LILKA_TEST_TIMEOUT_MS ?? '1800000',
    },
    stdio: 'inherit',
  });
  if (mutation.error) throw mutation.error;
  if (mutation.status !== 0) process.exit(mutation.status ?? 1);
  console.log('[full-suite] Mutation suite passed.');
}
