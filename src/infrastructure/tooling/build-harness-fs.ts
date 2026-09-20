import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync } from 'node:fs';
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
  const toolchain = spawnSync('rustc', ['-vV'], { encoding: 'utf8' });
  if (toolchain.status !== 0) throw new Error('Rust toolchain is required to identify native build artifacts');
  hash.update(
    JSON.stringify({
      platform: process.platform,
      arch: process.arch,
      bun: Bun.version,
      toolchain: toolchain.stdout,
      target: process.env.CARGO_BUILD_TARGET,
      flags: process.env.RUSTFLAGS,
      encodedFlags: process.env.CARGO_ENCODED_RUSTFLAGS,
    }),
  );
  hash.update(readFileSync(resolve('src/infrastructure/tooling/build-harness-fs.ts')));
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

function copyArtifact(source: string, destination: string): void {
  const temporary = `${destination}.${process.pid}.tmp`;
  copyFileSync(source, temporary);
  renameSync(temporary, destination);
}

function copyArtifacts(sourceDirectory: string, destinationDirectory: string): void {
  mkdirSync(destinationDirectory, { recursive: true });
  copyArtifact(resolve(sourceDirectory, 'harness-fs.node'), resolve(destinationDirectory, 'harness-fs.node'));
  if (process.platform === 'linux') {
    copyArtifact(resolve(sourceDirectory, 'memory-sandbox'), resolve(destinationDirectory, 'memory-sandbox'));
    chmodSync(resolve(destinationDirectory, 'memory-sandbox'), 0o755);
  }
}

function materializeReleaseArtifacts(): void {
  mkdirSync(output, { recursive: true });
  copyArtifact(resolve(output, 'release', library), resolve(output, 'harness-fs.node'));
  if (process.platform === 'linux') {
    copyArtifact(resolve(output, 'release', 'memory-sandbox'), resolve(output, 'memory-sandbox'));
    chmodSync(resolve(output, 'memory-sandbox'), 0o755);
  }
}

const harnessBuildStartedAt = performance.now();
const fingerprint = computeFingerprint();
const cacheDirectory = resolve('.lilka/cache/native', fingerprint);

const cacheHit = cacheArtifactsExist(cacheDirectory);
if (cacheHit) {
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

// #region agent log
fetch('http://127.0.0.1:7458/ingest/e4441d6a-1523-4df8-be51-b735a8259798', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Debug-Session-Id': '853203' },
  body: JSON.stringify({
    sessionId: '853203',
    runId: process.env.LILKA_DEBUG_BOOT_RUN_ID ?? 'pre-fix',
    hypothesisId: 'A',
    location: 'src/infrastructure/tooling/build-harness-fs.ts',
    message: 'build-harness-fs-done',
    data: {
      durationMs: Math.round(performance.now() - harnessBuildStartedAt),
      cacheHit,
      fingerprint,
    },
    timestamp: Date.now(),
  }),
}).catch(() => {});
// #endregion
