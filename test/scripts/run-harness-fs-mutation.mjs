import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const repoRoot = process.cwd();
const manifestPath = 'src/infrastructure/native/harness-fs/Cargo.toml';
const targetDir = 'output/native/harness-fs';
const outputDir = resolve('reports/mutation/harness-fs');

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    env: process.env,
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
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
run('cargo', ['mutants', '--manifest-path', manifestPath, '--target-dir', targetDir, '--output', outputDir]);

console.log(`[harness-fs-mutation] Reports written to ${outputDir}`);
