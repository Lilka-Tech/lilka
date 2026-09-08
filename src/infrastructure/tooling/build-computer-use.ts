import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

// Computer Use native actuation addon (macOS PID/AX input). Built with the same
// napi-rs/Cargo toolchain as harness-fs so it reuses the desktop-runtime copy,
// loader, and CI paths. On non-macOS this still compiles to a stub that reports
// `is_available() === false`, so the loader degrades cleanly everywhere.
const target = resolve('output/native/computer-use');
const result = spawnSync(
  'cargo',
  ['build', '--locked', '--release', '--manifest-path', 'src/infrastructure/native/computer-use/Cargo.toml', '--target-dir', target],
  { stdio: 'inherit' },
);
if (result.error) throw new Error('Building the Computer Use native addon requires the Rust toolchain.', { cause: result.error });
if (result.status !== 0) process.exit(result.status ?? 1);

const library =
  process.platform === 'win32' ? 'lilka_computer_use.dll' : process.platform === 'darwin' ? 'liblilka_computer_use.dylib' : 'liblilka_computer_use.so';
mkdirSync(target, { recursive: true });
copyFileSync(resolve(target, 'release', library), resolve(target, 'computer-use.node'));
