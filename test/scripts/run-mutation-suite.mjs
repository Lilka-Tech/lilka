import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { changedFiles } from '../../src/infrastructure/repo/scripts/ci/impact.mjs';
import { mutationImpact } from '../../src/infrastructure/repo/scripts/ci/mutation-impact.mjs';

const boundedEnv = {
  ...process.env,
  LILKA_TEST_MAX_RSS_MIB: process.env.LILKA_TEST_MAX_RSS_MIB ?? '4096',
  LILKA_TEST_TIMEOUT_MS: process.env.LILKA_TEST_TIMEOUT_MS ?? '1800000',
};

function runBounded(command, ...args) {
  const result = spawnSync(process.execPath, ['test/scripts/run-bounded-command.mjs', command, ...args], {
    cwd: process.cwd(),
    env: boundedEnv,
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

mkdirSync('reports/mutation', { recursive: true });

const impact = mutationImpact(changedFiles(process.env.CI_BASE_SHA));
if (impact.typescript) {
  console.log('[mutation-suite] Running TypeScript mutation (Stryker)…');
  runBounded('bunx', 'stryker', 'run', 'test/stryker.config.mjs');

  runBounded('bun', 'src/infrastructure/repo/scripts/ci/check-mutation.mjs');
}
if (impact.native) {
  console.log('[mutation-suite] Running native harness-fs mutation (cargo-mutants)…');
  runBounded('bun', 'test/scripts/run-harness-fs-mutation.mjs');
}
console.log('[mutation-suite] Mutation suite passed.', impact);
