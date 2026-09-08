import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const target = resolve('output/native/harness-fs');
const result = spawnSync(
  'cargo',
  ['build', '--locked', '--release', '--manifest-path', 'src/infrastructure/native/harness-fs/Cargo.toml', '--target-dir', target],
  { stdio: 'inherit' },
);
if (result.error) throw new Error('Building Harness filesystem protection requires the Rust toolchain.', { cause: result.error });
if (result.status !== 0) process.exit(result.status ?? 1);
const library = process.platform === 'win32' ? 'lilka_harness_fs.dll' : process.platform === 'darwin' ? 'liblilka_harness_fs.dylib' : 'liblilka_harness_fs.so';
mkdirSync(target, { recursive: true });
copyFileSync(resolve(target, 'release', library), resolve(target, 'harness-fs.node'));
if (process.platform === 'linux') {
  copyFileSync(resolve(target, 'release', 'memory-sandbox'), resolve(target, 'memory-sandbox'));
  chmodSync(resolve(target, 'memory-sandbox'), 0o755);
}
