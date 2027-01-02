import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const HELPER_BUNDLE_IDENTIFIER = 'com.lilka.app.computer-use';
const packageRoot = resolve('node_modules/open-computer-use');
const outputDirectory = resolve('output/native/computer-use');
const helperFilename = process.platform === 'win32' ? 'lilka-computer-use.exe' : 'lilka-computer-use';

function resolveSourceBinary(): { sourcePath: string; thinArch: 'arm64' | 'x86_64' | null } {
  if (process.platform === 'darwin') {
    return {
      sourcePath: resolve(packageRoot, 'dist/Open Computer Use.app/Contents/MacOS/OpenComputerUse'),
      thinArch: process.arch === 'arm64' ? 'arm64' : process.arch === 'x64' ? 'x86_64' : null,
    };
  }
  const archDir = process.arch === 'arm64' ? 'arm64' : process.arch === 'x64' ? 'amd64' : null;
  if (!archDir) {
    throw new Error(`Unsupported architecture for embedded computer-use helper: ${process.platform}/${process.arch}`);
  }
  if (process.platform === 'linux') {
    return {
      sourcePath: resolve(packageRoot, 'dist/linux', archDir, 'open-computer-use'),
      thinArch: null,
    };
  }
  if (process.platform === 'win32') {
    return {
      sourcePath: resolve(packageRoot, 'dist/windows', archDir, 'open-computer-use.exe'),
      thinArch: null,
    };
  }
  throw new Error(`Unsupported platform for embedded computer-use helper: ${process.platform}`);
}

function readPackageVersion(): string {
  const pkgJsonPath = resolve(packageRoot, 'package.json');
  if (!existsSync(pkgJsonPath)) {
    throw new Error('Missing dependency open-computer-use in node_modules. Run "bun install" first.');
  }
  const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as { version?: string };
  return pkg.version ?? 'unknown';
}

function computeFingerprint(sourcePath: string, version: string, thinArch: string | null): string {
  const hash = createHash('sha256');
  hash.update(
    JSON.stringify({
      platform: process.platform,
      arch: process.arch,
      thinArch,
      version,
      identifier: HELPER_BUNDLE_IDENTIFIER,
    }),
  );
  hash.update(readFileSync(resolve('src/infrastructure/tooling/build-computer-use-helper.ts')));
  hash.update(readFileSync(sourcePath));
  return hash.digest('hex');
}

function copyAtomic(source: string, destination: string): void {
  const temporary = `${destination}.${process.pid}.tmp`;
  copyFileSync(source, temporary);
  if (process.platform !== 'win32') chmodSync(temporary, 0o755);
  renameSync(temporary, destination);
}

function prepareDarwinBinary(sourcePath: string, destination: string, thinArch: 'arm64' | 'x86_64' | null): void {
  const temporary = `${destination}.${process.pid}.tmp`;
  try {
    let extracted = false;
    if (thinArch) {
      const lipo = spawnSync('lipo', ['-thin', thinArch, sourcePath, '-output', temporary], { encoding: 'utf8' });
      extracted = lipo.status === 0 && existsSync(temporary);
    }
    if (!extracted) {
      copyFileSync(sourcePath, temporary);
    }
    chmodSync(temporary, 0o755);

    const sign = spawnSync('codesign', ['--force', '--sign', '-', '--identifier', HELPER_BUNDLE_IDENTIFIER, temporary], {
      encoding: 'utf8',
    });
    if (sign.error) {
      throw new Error('codesign is required on macOS to re-sign lilka-computer-use.', { cause: sign.error });
    }
    if (sign.status !== 0) {
      throw new Error(`codesign failed for lilka-computer-use: ${(sign.stderr || sign.stdout || '').trim()}`);
    }
    renameSync(temporary, destination);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

const version = readPackageVersion();
const { sourcePath, thinArch } = resolveSourceBinary();
if (!existsSync(sourcePath)) {
  throw new Error(`Embedded computer-use binary not found in package: ${sourcePath}`);
}

const fingerprint = computeFingerprint(sourcePath, version, thinArch);
const cacheDirectory = resolve('node_modules/.cache/lilka/computer-use-helper', fingerprint);
const cachedBinary = resolve(cacheDirectory, helperFilename);
const destination = resolve(outputDirectory, helperFilename);

mkdirSync(outputDirectory, { recursive: true });

if (existsSync(cachedBinary)) {
  console.log(`[build:computer-use-helper] cache hit (version=${version}, fingerprint=${fingerprint.slice(0, 12)})`);
  copyAtomic(cachedBinary, destination);
} else {
  console.log(`[build:computer-use-helper] staging standalone helper (version=${version}, platform=${process.platform}/${process.arch})`);
  if (process.platform === 'darwin') {
    prepareDarwinBinary(sourcePath, destination, thinArch);
  } else {
    copyAtomic(sourcePath, destination);
  }
  mkdirSync(cacheDirectory, { recursive: true });
  copyAtomic(destination, cachedBinary);
}
