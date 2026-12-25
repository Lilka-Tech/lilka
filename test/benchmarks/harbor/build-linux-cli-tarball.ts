#!/usr/bin/env bun
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { resolveDockerHostEnv } from './run-harbor-suite';

export type LinuxTarballArch = 'arm64' | 'x64';

export interface BuildLinuxCliTarballOptions {
  arch: LinuxTarballArch;
  outDir: string;
  bunVersion: string;
  includeBun: boolean;
  skipSmoke: boolean;
  dryRun: boolean;
  repoRoot: string;
}

const DEFAULT_BUN_VERSION = '1.4.2';
const DEFAULT_OUT_DIR = 'dist-lilka-cli-linux';
// Build on Ubuntu 22.04 (glibc 2.35) so compiled native addons (sqlite3, harness-fs.node)
// load cleanly on Debian 12 (glibc 2.36), Ubuntu 22.04 (2.35), Ubuntu 24.04 (2.39), and Debian 13 (2.41).
export const LINUX_TARBALL_BUILDER_IMAGE = 'ubuntu:22.04';

function parseCliFlags(argv: readonly string[]): Record<string, string | boolean> {
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const eq = token.indexOf('=');
    if (eq > 2) {
      flags[token.slice(2, eq)] = token.slice(eq + 1);
      continue;
    }
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      flags[key] = true;
    } else {
      flags[key] = next;
      i += 1;
    }
  }
  return flags;
}

function normalizeArch(raw: string | boolean | undefined): LinuxTarballArch {
  if (raw === 'x64' || raw === 'amd64' || raw === 'x86_64') return 'x64';
  return 'arm64';
}

export function parseBuildTarballArgs(argv: readonly string[], cwd = process.cwd()): BuildLinuxCliTarballOptions {
  const flags = parseCliFlags(argv);
  const outDirRaw = typeof flags['out-dir'] === 'string' && flags['out-dir'].trim() ? flags['out-dir'].trim() : DEFAULT_OUT_DIR;
  const bunVersion = typeof flags['bun-version'] === 'string' && flags['bun-version'].trim() ? flags['bun-version'].trim() : DEFAULT_BUN_VERSION;
  return {
    arch: normalizeArch(flags.arch),
    outDir: path.resolve(cwd, outDirRaw),
    bunVersion,
    includeBun: flags['include-bun'] === true || flags['include-bun'] === 'true',
    skipSmoke: flags['skip-smoke'] === true || flags['skip-smoke'] === 'true',
    dryRun: flags['dry-run'] === true || flags['dry-run'] === 'true',
    repoRoot: path.resolve(cwd),
  };
}

export function resolveTarballOutputPaths(options: Pick<BuildLinuxCliTarballOptions, 'arch' | 'outDir'>): {
  archiveName: string;
  tarballPath: string;
  checksumPath: string;
} {
  const archiveName = `lilka-cli-linux-${options.arch}.tar.gz`;
  const tarballPath = path.join(options.outDir, archiveName);
  const checksumPath = `${tarballPath}.sha256`;
  return { archiveName, tarballPath, checksumPath };
}

export function buildContainerScript(options: Pick<BuildLinuxCliTarballOptions, 'arch' | 'includeBun' | 'skipSmoke'> & { bunVersion?: string }): string {
  const bunVersion = options.bunVersion?.trim() || DEFAULT_BUN_VERSION;
  const { archiveName } = resolveTarballOutputPaths({ arch: options.arch, outDir: '/out' });
  const buildArgs = options.includeBun ? ' -- --include-bun' : '';
  const smokeBlock = options.skipSmoke
    ? 'echo "[build-linux-tarball] Skipping smoke test (--skip-smoke)"'
    : [
        'SMOKE_DIR="$(mktemp -d)"',
        `trap 'rm -rf "\${SMOKE_DIR}"' EXIT`,
        `tar -xzf "/out/${archiveName}" -C "\${SMOKE_DIR}"`,
        `"\${SMOKE_DIR}/bin/lilka" --help >/dev/null`,
        `LILKA_DISABLE_BACKGROUND_MODEL_SYNC=true LILKA_DISABLE_DEFAULT_HOOKS=true "\${SMOKE_DIR}/bin/lilka" doctor --output json --ephemeral`,
        `LILKA_DISABLE_BACKGROUND_MODEL_SYNC=true LILKA_DISABLE_DEFAULT_HOOKS=true "\${SMOKE_DIR}/bin/lilka" bootstrap --ephemeral >/dev/null`,
        'echo "[build-linux-tarball] Smoke test passed inside Linux container"',
      ].join('\n');

  return [
    'set -euo pipefail',
    'export DEBIAN_FRONTEND=noninteractive',
    'export CARGO_HOME=/cache/cargo',
    'export RUSTUP_HOME=/cache/rustup',
    'export BUN_INSTALL_CACHE_DIR=/cache/bun',
    'export npm_config_devdir=/cache/node-gyp',
    `export BUN_INSTALL="/cache/bun-dist/v${bunVersion}"`,
    `export PATH="\${BUN_INSTALL}/bin:/cache/cargo/bin:\${PATH}"`,
    'mkdir -p /cache/cargo /cache/rustup /cache/bun /cache/bun-dist /cache/node-gyp /cache/lilka-native-cache /tmp/lilka-cli-build-src',
    '',
    'if ! command -v gcc >/dev/null 2>&1 || ! command -v python3 >/dev/null 2>&1 || ! command -v tar >/dev/null 2>&1 || ! command -v unzip >/dev/null 2>&1 || ! command -v curl >/dev/null 2>&1; then',
    '  apt-get update -qq',
    '  apt-get install -y -qq --no-install-recommends build-essential python3 python3-distutils curl ca-certificates pkg-config git tar unzip',
    '  rm -rf /var/lib/apt/lists/*',
    'fi',
    '',
    `if ! command -v bun >/dev/null 2>&1 || [ "$(bun --version 2>/dev/null || true)" != "${bunVersion}" ]; then`,
    `  curl -fsSL https://bun.sh/install | bash -s -- "bun-v${bunVersion}"`,
    'fi',
    'ln -sf "$(command -v bun)" /usr/local/bin/node',
    '',
    'if ! cargo --version >/dev/null 2>&1; then',
    '  curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain stable',
    'fi',
    '',
    'echo "[build-linux-tarball] Staging clean Linux workspace from /src..."',
    'tar --exclude=./node_modules --exclude=./.git --exclude=./.spannercg --exclude=./test/benchmarks/reports --exclude=./dist-lilka-cli --exclude=./dist-lilka-cli-linux --exclude=./dist-electron --exclude=./dist-electron-out --exclude=./output/native -C /src -cf - . | tar -C /tmp/lilka-cli-build-src -xf -',
    'cd /tmp/lilka-cli-build-src',
    '',
    'echo "[build-linux-tarball] Installing Linux dependencies (sqlite3, sqlite-vec)..."',
    'bun install --frozen-lockfile',
    'mkdir -p node_modules/.cache/lilka',
    'ln -sfn /cache/lilka-native-cache node_modules/.cache/lilka/native',
    '',
    'echo "[build-linux-tarball] Rebuilding sqlite3 native addon from source against builder glibc..."',
    '(cd node_modules/sqlite3 && bun x --bun node-gyp rebuild --target=22.14.0 --dist-url=https://nodejs.org/download/release --napi_build_version=6)',
    '',
    'echo "[build-linux-tarball] Building native harness-fs and Lilka CLI runtime..."',
    `bun run build:cli-runtime${buildArgs}`,
    '',
    `echo "[build-linux-tarball] Packaging /out/${archiveName}..."`,
    `tar -czf "/out/${archiveName}" -C /tmp/lilka-cli-build-src/dist-lilka-cli .`,
    `(cd /out && sha256sum "${archiveName}" > "${archiveName}.sha256")`,
    smokeBlock,
    `ls -lh "/out/${archiveName}" "/out/${archiveName}.sha256"`,
  ].join('\n');
}

export function buildDockerRunCommand(options: BuildLinuxCliTarballOptions): string[] {
  const dockerPlatform = options.arch === 'x64' ? 'linux/amd64' : 'linux/arm64';
  const script = buildContainerScript(options);
  return [
    'docker',
    'run',
    '--rm',
    '--platform',
    dockerPlatform,
    '-v',
    `${options.repoRoot}:/src:ro`,
    '-v',
    `${options.outDir}:/out`,
    '-v',
    `lilka-cli-linux-build-cache-${options.arch}:/cache`,
    LINUX_TARBALL_BUILDER_IMAGE,
    'bash',
    '-lc',
    script,
  ];
}

export function buildLinuxCliTarball(
  options: BuildLinuxCliTarballOptions,
  deps?: {
    env?: NodeJS.ProcessEnv;
    resolveDockerFn?: typeof resolveDockerHostEnv;
    spawnFn?: typeof spawnSync;
  },
): { tarballPath: string; checksumPath: string; dockerHost?: string; command: string[]; dryRun: boolean } {
  const env = deps?.env ?? process.env;
  const resolveDocker = deps?.resolveDockerFn ?? resolveDockerHostEnv;
  const docker = resolveDocker(env);
  const { tarballPath, checksumPath } = resolveTarballOutputPaths(options);
  const command = buildDockerRunCommand(options);

  if (options.dryRun) {
    return { tarballPath, checksumPath, dockerHost: docker.dockerHost, command, dryRun: true };
  }

  if (!docker.dockerAvailable) {
    throw new Error(`Docker/Colima daemon unavailable (${docker.dockerMessage}). Start Colima with: colima start --cpu 6 --memory 8 --disk 60 --arch aarch64`);
  }

  mkdirSync(options.outDir, { recursive: true });
  const childEnv: NodeJS.ProcessEnv = {
    ...env,
    ...(!env.DOCKER_HOST?.trim() && docker.dockerHost ? { DOCKER_HOST: docker.dockerHost } : {}),
  };

  const runSpawn = deps?.spawnFn ?? spawnSync;
  const proc = runSpawn(command[0], command.slice(1), {
    cwd: options.repoRoot,
    env: childEnv,
    stdio: 'inherit',
  });

  if (proc.status !== 0) {
    throw new Error(`Linux CLI tarball build failed with exit code ${proc.status ?? 1}`);
  }
  if (!existsSync(tarballPath)) {
    throw new Error(`Expected Linux CLI tarball was not created at ${tarballPath}`);
  }

  return { tarballPath, checksumPath, dockerHost: docker.dockerHost, command, dryRun: false };
}

if (import.meta.main) {
  const options = parseBuildTarballArgs(process.argv.slice(2));
  const result = buildLinuxCliTarball(options);
  if (result.dryRun) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          tarballPath: result.tarballPath,
          checksumPath: result.checksumPath,
          dockerHost: result.dockerHost ?? null,
          command: result.command,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(`[build-linux-tarball] Built ${result.tarballPath} (checksum: ${result.checksumPath})`);
  }
}
