import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const nativeRoot = resolve('src/infrastructure/native/ambient-capture');
const output = resolve('output/native/ambient-capture');
const library =
  process.platform === 'win32' ? 'lilka_ambient_native.dll' : process.platform === 'darwin' ? 'liblilka_ambient_native.dylib' : 'liblilka_ambient_native.so';

function collectSources(directory: string): string[] {
  const entries = readdirSync(directory, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const fullPath = resolve(directory, entry.name);
    if (entry.isDirectory()) return entry.name === 'target' ? [] : collectSources(fullPath);
    return entry.isFile() ? [fullPath] : [];
  });
}

function computeFingerprint(): string {
  const hash = createHash('sha256');
  const toolchain = spawnSync('rustc', ['-vV'], { encoding: 'utf8' });
  if (toolchain.status !== 0) throw new Error('Rust toolchain is required to build lilka-ambient-native');
  hash.update(
    JSON.stringify({
      platform: process.platform,
      arch: process.arch,
      bun: Bun.version,
      toolchain: toolchain.stdout,
      target: process.env.CARGO_BUILD_TARGET,
      flags: process.env.RUSTFLAGS,
    }),
  );
  hash.update(readFileSync(resolve('src/infrastructure/tooling/build-ambient-native.ts')));
  for (const file of collectSources(nativeRoot).sort()) {
    hash.update(relative(nativeRoot, file));
    hash.update('\0');
    hash.update(readFileSync(file));
  }
  return hash.digest('hex');
}

function copyArtifact(source: string, destination: string): void {
  const temporary = `${destination}.${process.pid}.tmp`;
  copyFileSync(source, temporary);
  renameSync(temporary, destination);
}

const fingerprint = computeFingerprint();
const cacheDirectory = resolve('node_modules/.cache/lilka/ambient-native', fingerprint);
const cachedBinary = resolve(cacheDirectory, 'ambient-capture.node');

if (existsSync(cachedBinary)) {
  console.log(`[build:ambient-native] native cache hit (fingerprint=${fingerprint})`);
  mkdirSync(output, { recursive: true });
  copyArtifact(cachedBinary, resolve(output, 'ambient-capture.node'));
} else {
  console.log(`[build:ambient-native] native cache miss (fingerprint=${fingerprint})`);
  const lockfilePath = resolve(nativeRoot, 'Cargo.lock');
  const args = [
    'build',
    ...(existsSync(lockfilePath) ? ['--locked'] : []),
    '--release',
    '--manifest-path',
    'src/infrastructure/native/ambient-capture/Cargo.toml',
    '--target-dir',
    output,
  ];
  const result = spawnSync('cargo', args, { stdio: 'inherit' });
  if (result.error) throw new Error('Building lilka-ambient-native requires the Rust toolchain.', { cause: result.error });
  if (result.status !== 0) process.exit(result.status ?? 1);
  mkdirSync(output, { recursive: true });
  copyArtifact(resolve(output, 'release', library), resolve(output, 'ambient-capture.node'));
  mkdirSync(cacheDirectory, { recursive: true });
  copyArtifact(resolve(output, 'ambient-capture.node'), cachedBinary);
}
