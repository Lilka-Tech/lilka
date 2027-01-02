import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { transform } from 'esbuild';

const projectRoot = path.resolve(process.cwd());
const outputRoot = path.join(projectRoot, 'dist-lilka-cli');
const includeBun = process.argv.includes('--include-bun');
const CORE_BUDGET_MIB = 40;

function copy(source: string, destination: string): void {
  const absoluteSource = path.join(projectRoot, source);
  if (!existsSync(absoluteSource)) throw new Error(`Required CLI runtime file is missing: ${source}`);
  const absoluteDestination = path.join(outputRoot, destination);
  mkdirSync(path.dirname(absoluteDestination), { recursive: true });
  cpSync(absoluteSource, absoluteDestination, { recursive: true });
}

function copySqliteDependencies(): void {
  const sqliteFiles = ['package.json', 'lib/sqlite3.js', 'lib/sqlite3-binding.js', 'lib/trace.js', 'build/Release/node_sqlite3.node'];
  for (const file of sqliteFiles) copy(`node_modules/sqlite3/${file}`, `node_modules/sqlite3/${file}`);
  for (const file of ['package.json', 'bindings.js']) copy(`node_modules/bindings/${file}`, `node_modules/bindings/${file}`);
  for (const file of ['package.json', 'index.js']) copy(`node_modules/file-uri-to-path/${file}`, `node_modules/file-uri-to-path/${file}`);
}

const SQLITE_VEC_OS_MAP: Readonly<Record<string, string>> = {
  win32: 'windows',
};

const SQLITE_VEC_EXT_MAP: Readonly<Record<string, string>> = {
  win32: 'dll',
  darwin: 'dylib',
};

function resolveSqliteVecPlatform(): { platformPackage: string; extension: string } {
  const os = SQLITE_VEC_OS_MAP[process.platform] ?? process.platform;
  const extension = SQLITE_VEC_EXT_MAP[process.platform] ?? 'so';
  return { platformPackage: `sqlite-vec-${os}-${process.arch}`, extension };
}

function copySqliteVec(): void {
  const { platformPackage, extension } = resolveSqliteVecPlatform();
  for (const file of ['package.json', 'index.cjs', 'index.mjs', 'index.d.ts']) {
    copy(`node_modules/sqlite-vec/${file}`, `node_modules/sqlite-vec/${file}`);
  }
  copy(`node_modules/${platformPackage}/package.json`, `node_modules/${platformPackage}/package.json`);
  copy(`node_modules/${platformPackage}/vec0.${extension}`, `node_modules/${platformPackage}/vec0.${extension}`);
}

/**
 * Stages `@dotagents/sdk` sources and `zod` runtime modules so bundled CLI runs
 * resolve DotAgents tools/hooks directly from the runtime without polluting `.agents/`.
 */
function copyDotAgentsRuntimeDependencies(): void {
  copy('src/shared/dotagents-sdk', 'dotagents-sdk');
  const zodEntries = ['package.json', 'index.js', 'index.cjs', 'v3', 'v4', 'v4-mini', 'mini', 'locales'];
  for (const entry of zodEntries) {
    copy(`node_modules/zod/${entry}`, `node_modules/zod/${entry}`);
  }
}

function writeBinShim(): void {
  const shimPath = path.join(outputRoot, 'bin', 'lilka');
  const shimContent = `#!/usr/bin/env sh
set -eu
SOURCE="$0"
while [ -L "$SOURCE" ]; do
  DIR="$(CDPATH= cd -- "$(dirname -- "$SOURCE")" && pwd)"
  TARGET="$(readlink "$SOURCE")"
  case "$TARGET" in
    /*) SOURCE="$TARGET" ;;
    *) SOURCE="$DIR/$TARGET" ;;
  esac
done
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$SOURCE")" && pwd)"
RUNTIME_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
if [ -z "\${LILKA_HARNESS_FS_PATH:-}" ] && [ -f "$RUNTIME_ROOT/native/harness-fs.node" ]; then
  export LILKA_HARNESS_FS_PATH="$RUNTIME_ROOT/native/harness-fs.node"
fi
if [ -x "$RUNTIME_ROOT/bin/bun" ]; then
  BUN_BIN="$RUNTIME_ROOT/bin/bun"
else
  BUN_BIN="\${BUN_BIN:-bun}"
fi
exec "$BUN_BIN" run "$RUNTIME_ROOT/server/cli.js" "$@"
`;
  writeFileSync(shimPath, shimContent, 'utf8');
  if (process.platform !== 'win32') chmodSync(shimPath, 0o755);
}

function normalizeRuntimePath(entry: string): string {
  return entry.replaceAll('\\', '/');
}

function writeManifest(): { totalBytes: number; coreBytes: number; bunBytes: number } {
  const files: Array<{ path: string; bytes: number }> = [];
  for (const entry of new Bun.Glob('**/*').scanSync({ cwd: outputRoot, onlyFiles: true })) {
    const filePath = path.join(outputRoot, entry);
    files.push({ path: normalizeRuntimePath(entry), bytes: Bun.file(filePath).size });
  }
  files.sort((left, right) => right.bytes - left.bytes);

  const totalBytes = files.reduce((total, file) => total + file.bytes, 0);
  const bunBytes = files.filter((file) => file.path === 'bin/bun' || file.path === 'bin/bun.exe').reduce((total, file) => total + file.bytes, 0);
  const coreBytes = totalBytes - bunBytes;

  writeFileSync(
    path.join(outputRoot, 'cli-runtime-manifest.json'),
    `${JSON.stringify(
      {
        platform: process.platform,
        arch: process.arch,
        bunVersion: Bun.version,
        includeBun,
        totalBytes,
        coreBytes,
        bunBytes,
        coreBudgetBytes: CORE_BUDGET_MIB * 1024 * 1024,
        files,
      },
      null,
      2,
    )}\n`,
  );

  if (coreBytes >= CORE_BUDGET_MIB * 1024 * 1024) {
    throw new Error(`CLI core runtime exceeds ${CORE_BUDGET_MIB} MiB: ${(coreBytes / 1024 / 1024).toFixed(2)} MiB`);
  }

  return { totalBytes, coreBytes, bunBytes };
}

const CLI_BUNDLE_EXTERNALS = [
  'electron',
  'sqlite3',
  'sqlite-vec',
  'bun-pty',
  'pino-pretty',
  '@nestjs/websockets',
  '@nestjs/microservices',
  '@fastify/view',
  '@nestjs/platform-express',
  'class-transformer',
  'class-validator',
];

const RUNTIME_BINDINGS_HEADER = `import { fileURLToPath as __lilkaFileURLToPath } from 'node:url';
import { dirname as __lilkaDirname } from 'node:path';
const __lilkaRuntimeUrl = import.meta.url;
const __lilkaRuntimeFilename = __lilkaFileURLToPath(__lilkaRuntimeUrl);
const __lilkaRuntimeDirectory = __lilkaDirname(__lilkaRuntimeFilename);
`;

function runNativeHarnessBuild(): void {
  const nativeBuild = spawnSync(process.execPath, ['run', 'build:harness-fs'], { cwd: projectRoot, stdio: 'inherit' });
  if (nativeBuild.error) throw nativeBuild.error;
  if (nativeBuild.status !== 0) throw new Error('Harness native filesystem build failed');
}

function prepareOutputDirectories(): void {
  rmSync(outputRoot, { recursive: true, force: true });
  mkdirSync(path.join(outputRoot, 'bin'), { recursive: true });
  mkdirSync(path.join(outputRoot, 'server'), { recursive: true });
  mkdirSync(path.join(outputRoot, 'node_modules'), { recursive: true });
}

async function bundleCliEntrypoint(): Promise<Bun.BuildOutput> {
  const build = await Bun.build({
    entrypoints: [path.join(projectRoot, 'src/cli/main.ts')],
    outdir: path.join(outputRoot, 'server'),
    naming: 'cli.js',
    target: 'bun',
    format: 'esm',
    conditions: ['production'],
    define: {
      __dirname: '__lilkaRuntimeDirectory',
      __filename: '__lilkaRuntimeFilename',
      'import.meta.dir': '__lilkaRuntimeDirectory',
      'import.meta.path': '__lilkaRuntimeFilename',
      'import.meta.url': '__lilkaRuntimeUrl',
    },
    minify: { syntax: true, whitespace: true, identifiers: false },
    sourcemap: process.env.LILKA_CLI_DIAGNOSTIC_BUILD === 'true' ? 'external' : 'none',
    external: CLI_BUNDLE_EXTERNALS,
  });

  if (!build.success) {
    for (const log of build.logs) console.error(log);
    process.exit(1);
  }
  return build;
}

async function compactBundleCode(code: string): Promise<string> {
  if (process.env.LILKA_CLI_DIAGNOSTIC_BUILD === 'true') return code;
  const compact = await transform(code, {
    loader: 'js',
    target: 'esnext',
    minifyIdentifiers: true,
    minifyWhitespace: true,
    keepNames: true,
  });
  return compact.code;
}

async function postProcessBuildOutputs(outputs: Bun.BuildArtifact[]): Promise<void> {
  for (const artifact of outputs) {
    if (!artifact.path.endsWith('.js')) continue;
    const code = await compactBundleCode(RUNTIME_BINDINGS_HEADER + (await artifact.text()));
    if (code.includes(projectRoot)) throw new Error(`CLI bundle contains a build-machine path: ${artifact.path}`);
    writeFileSync(artifact.path, code);
  }
}

function copyBundledBunBinaryIfRequested(): void {
  if (!includeBun) return;
  const bunName = process.platform === 'win32' ? 'bun.exe' : 'bun';
  const target = path.join(outputRoot, 'bin', bunName);
  copyFileSync(process.execPath, target);
  if (process.platform !== 'win32') chmodSync(target, 0o755);
}

function copyLinuxMemorySandboxIfPresent(): void {
  if (process.platform !== 'linux') return;
  if (!existsSync(path.join(projectRoot, 'output/native/harness-fs/memory-sandbox'))) return;
  copy('output/native/harness-fs/memory-sandbox', 'native/memory-sandbox');
  chmodSync(path.join(outputRoot, 'native/memory-sandbox'), 0o755);
}

function writeRuntimePackageJson(): void {
  const packageJson = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8')) as { version: string };
  writeFileSync(
    path.join(outputRoot, 'package.json'),
    `${JSON.stringify({ name: 'lilka-cli-runtime', private: true, type: 'module', version: packageJson.version }, null, 2)}\n`,
  );
}

async function main(): Promise<void> {
  runNativeHarnessBuild();
  prepareOutputDirectories();
  const build = await bundleCliEntrypoint();
  await postProcessBuildOutputs(build.outputs);

  writeBinShim();
  copyBundledBunBinaryIfRequested();
  copySqliteDependencies();
  copySqliteVec();
  copyDotAgentsRuntimeDependencies();
  copy('output/native/harness-fs/harness-fs.node', 'native/harness-fs.node');
  copyLinuxMemorySandboxIfPresent();
  writeRuntimePackageJson();

  const manifest = writeManifest();
  console.info(
    `CLI runtime created at ${outputRoot} (core: ${(manifest.coreBytes / 1024 / 1024).toFixed(2)} MiB, total: ${(manifest.totalBytes / 1024 / 1024).toFixed(2)} MiB, includeBun: ${includeBun})`,
  );
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
