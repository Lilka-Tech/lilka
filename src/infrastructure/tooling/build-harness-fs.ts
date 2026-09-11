import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const harnessRoot = resolve('src/infrastructure/native/harness-fs');
const output = resolve('output/native/harness-fs');
const library = process.platform === 'win32' ? 'lilka_harness_fs.dll' : process.platform === 'darwin' ? 'liblilka_harness_fs.dylib' : 'liblilka_harness_fs.so';

function collectHarnessSources(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'target') continue;
      files.push(...collectHarnessSources(fullPath));
      continue;
    }
    if (entry.isFile()) files.push(fullPath);
  }
  return files;
}

function computeFingerprint(): string {
  const hash = createHash('sha256');
  hash.update(readFileSync(resolve(harnessRoot, 'Cargo.lock')));
  for (const file of collectHarnessSources(harnessRoot).sort()) {
    hash.update(relative(harnessRoot, file));
    hash.update('\0');
    hash.update(readFileSync(file));
  }
  return hash.digest('hex');
}

function cacheArtifactsExist(cacheDirectory: string): boolean {
  if (!existsSync(resolve(cacheDirectory, 'harness-fs.node'))) return false;
  if (process.platform === 'linux' && !existsSync(resolve(cacheDirectory, 'memory-sandbox'))) return false;
  return true;
}

function copyArtifacts(sourceDirectory: string, destinationDirectory: string): void {
  mkdirSync(destinationDirectory, { recursive: true });
  copyFileSync(resolve(sourceDirectory, 'harness-fs.node'), resolve(destinationDirectory, 'harness-fs.node'));
  if (process.platform === 'linux') {
    copyFileSync(resolve(sourceDirectory, 'memory-sandbox'), resolve(destinationDirectory, 'memory-sandbox'));
    chmodSync(resolve(destinationDirectory, 'memory-sandbox'), 0o755);
  }
}

function materializeReleaseArtifacts(): void {
  mkdirSync(output, { recursive: true });
  copyFileSync(resolve(output, 'release', library), resolve(output, 'harness-fs.node'));
  if (process.platform === 'linux') {
    copyFileSync(resolve(output, 'release', 'memory-sandbox'), resolve(output, 'memory-sandbox'));
    chmodSync(resolve(output, 'memory-sandbox'), 0o755);
  }
}

const fingerprint = computeFingerprint();
const cacheDirectory = resolve('.lilka/cache/native', fingerprint);

if (cacheArtifactsExist(cacheDirectory)) {
  console.log(`[build:harness-fs] native cache hit (fingerprint=${fingerprint})`);
  copyArtifacts(cacheDirectory, output);
} else {
  console.log(`[build:harness-fs] native cache miss (fingerprint=${fingerprint})`);
  const result = spawnSync(
    'cargo',
    ['build', '--locked', '--release', '--manifest-path', 'src/infrastructure/native/harness-fs/Cargo.toml', '--target-dir', output],
    { stdio: 'inherit' },
  );
  if (result.error) throw new Error('Building Harness filesystem protection requires the Rust toolchain.', { cause: result.error });
  if (result.status !== 0) process.exit(result.status ?? 1);
  materializeReleaseArtifacts();
  copyArtifacts(output, cacheDirectory);
}
