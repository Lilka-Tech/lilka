import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const binaryName = process.platform === 'win32' ? 'lilka-test-runner.exe' : 'lilka-test-runner';
const binaryPath = resolve('output/native/test-runner/release', binaryName);

if (!existsSync(binaryPath)) {
  const build = spawnSync('bun', ['run', 'build:test-runner'], {
    stdio: 'inherit',
    cwd: process.cwd(),
    env: process.env,
  });
  if (build.error) throw build.error;
  if (build.status !== 0) process.exit(build.status ?? 1);
  if (!existsSync(binaryPath)) {
    console.error(`[test-runner] expected binary at ${binaryPath}`);
    process.exit(127);
  }
}

const run = spawnSync(binaryPath, process.argv.slice(2), {
  stdio: 'inherit',
  cwd: process.cwd(),
  env: process.env,
});
if (run.error) throw run.error;
process.exit(run.status ?? 0);
