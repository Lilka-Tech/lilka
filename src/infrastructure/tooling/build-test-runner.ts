import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const target = resolve('output/native/test-runner');
const binaryName = process.platform === 'win32' ? 'lilka-test-runner.exe' : 'lilka-test-runner';
const result = spawnSync(
  'cargo',
  ['build', '--locked', '--release', '--manifest-path', 'src/infrastructure/native/test-runner/Cargo.toml', '--target-dir', target],
  { stdio: 'inherit' },
);
if (result.error) throw new Error('Building the Lilka test runner requires the Rust toolchain.', { cause: result.error });
if (result.status !== 0) process.exit(result.status ?? 1);

mkdirSync(target, { recursive: true });
if (process.platform !== 'win32') {
  chmodSync(resolve(target, 'release', binaryName), 0o755);
}
