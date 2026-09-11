import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { extname, join } from 'node:path';

const nativeBuild = spawnSync(process.execPath, ['test/scripts/run-bounded-command.mjs', 'bun', 'run', 'build:harness-fs'], { stdio: 'inherit' });
if (nativeBuild.error) throw nativeBuild.error;
if (nativeBuild.status !== 0) process.exit(nativeBuild.status ?? 1);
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

const roots = ['test/unit', 'test/integration', 'test/e2e/marketplace'];
const explicit = [
  'test/e2e/lilka/agencies.e2e.test.ts',
  'test/e2e/lilka/agents.e2e.test.ts',
  'test/e2e/lilka/models.e2e.test.ts',
  'test/e2e/lilka/plugins.e2e.test.ts',
  'test/e2e/lilka/providers.e2e.test.ts',
  'test/e2e/lilka/skills.e2e.test.ts',
  'test/e2e/lilka/tasks.e2e.test.ts',
  'test/e2e/lilka/triggers.e2e.test.ts',
  'test/e2e/lilka/user-settings.e2e.test.ts',
  'test/e2e/lilka/server-workflows.e2e.test.ts',
];

function testFiles(path) {
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const child = join(path, entry.name);
    if (entry.isDirectory()) return testFiles(child);
    if (!entry.isFile()) return [];
    const extension = extname(entry.name);
    return /\.test\.(ts|tsx)$/.test(entry.name) && (extension === '.ts' || extension === '.tsx') ? [child] : [];
  });
}

const files = [...new Set([...roots.flatMap(testFiles), ...explicit])].sort();
const startAt = Math.max(1, Number.parseInt(process.env.LILKA_FULL_SUITE_START ?? '1', 10));
let passed = 0;

for (const [index, file] of files.entries()) {
  if (index + 1 < startAt) continue;
  process.stdout.write(`\r[full-suite] ${index + 1}/${files.length} ${file}`.padEnd(140));
  let result;
  for (let attempt = 1; attempt <= 2; attempt++) {
    result = spawnSync(
      process.execPath,
      ['test/scripts/run-bounded-command.mjs', 'bun', '--config=src/infrastructure/repo/bunfig.toml', 'test', '--concurrency=1', file],
      {
        cwd: process.cwd(),
        env: process.env,
        encoding: 'utf8',
      },
    );
    const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
    const bunRuntimeCrash = output.includes('Bun has crashed') || output.includes('panic(main thread)');
    if (result.status === 0 || !bunRuntimeCrash || attempt === 2) break;
    process.stdout.write(`\n[full-suite] Bun runtime crashed in ${file}; retrying once.\n`);
  }
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.stdout.write('\n');
    process.stdout.write(result.stdout ?? '');
    process.stderr.write(result.stderr ?? '');
    process.exit(result.status ?? 1);
  }
  passed++;
}

console.log(`\n[full-suite] ${passed} test files passed.`);

// Mutation testing as the final stage. It is the slowest gate (re-runs the suite per mutant), so it
// can be skipped for fast iterations with LILKA_SKIP_MUTATION=true; it runs by default otherwise.
if (process.env.LILKA_SKIP_MUTATION === 'true') {
  console.log('[full-suite] Mutation testing skipped (LILKA_SKIP_MUTATION=true).');
} else {
  console.log('[full-suite] Running mutation tests (Stryker)…');
  const mutation = spawnSync(process.execPath, ['test/scripts/run-bounded-command.mjs', 'bunx', 'stryker', 'run', 'test/stryker.config.mjs'], {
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
  console.log('[full-suite] Mutation tests passed.');
}
