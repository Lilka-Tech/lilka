import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { assertNativeMutation } from '../../scripts/ci/native-mutation.mjs';

const repoRoot = process.cwd();
const manifestPath = 'src/infrastructure/native/harness-fs/Cargo.toml';
const outputDir = resolve('reports/mutation/harness-fs');

function run(command, args, allowedExits = [0]) {
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    env: process.env,
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (!allowedExits.includes(result.status)) process.exit(result.status ?? 1);
}

function requireCargoMutants() {
  const probe = spawnSync('cargo', ['mutants', '--version'], {
    encoding: 'utf8',
    stdio: 'pipe',
  });
  if (probe.status === 0) return;
  console.error('[harness-fs-mutation] cargo mutants is unavailable. Install with: cargo install --locked cargo-mutants');
  process.exit(127);
}

mkdirSync(outputDir, { recursive: true });

console.log('[harness-fs-mutation] Building harness-fs…');
run('bun', ['run', 'build:harness-fs']);

requireCargoMutants();

console.log('[harness-fs-mutation] Running cargo mutants…');
rmSync(outputDir, { recursive: true, force: true });
// Local ignored .cargo/mutants.toml files must not alter CI coverage or break parsing.
run(
  'cargo',
  [
    'mutants',
    '--no-config',
    '--manifest-path',
    manifestPath,
    '--jobs',
    '4',
    '--timeout-multiplier',
    '4',
    '--minimum-test-timeout',
    '120',
    '--output',
    outputDir,
  ],
  [0, 2],
);
const baseline = JSON.parse(readFileSync('src/infrastructure/repo/native-mutation-baseline.json', 'utf8'));
if (process.platform !== baseline.platform) throw new Error('Native mutation baseline requires Linux; use the Linux CI environment');
const report = JSON.parse(readFileSync(resolve(outputDir, 'mutants.out/outcomes.json'), 'utf8'));
console.log(`Native mutation score: ${assertNativeMutation(report, baseline.minimumScore)}`);

console.log(`[harness-fs-mutation] Reports written to ${outputDir}`);
