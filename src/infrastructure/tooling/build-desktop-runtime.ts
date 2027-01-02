import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { transform } from 'esbuild';

const projectRoot = path.resolve(process.cwd());
const outputRoot = path.join(projectRoot, 'dist-lilka-runtime');

function copy(source: string, destination: string): void {
  const absoluteSource = path.join(projectRoot, source);
  if (!existsSync(absoluteSource)) throw new Error(`Required runtime file is missing: ${source}`);
  const absoluteDestination = path.join(outputRoot, destination);
  mkdirSync(path.dirname(absoluteDestination), { recursive: true });
  cpSync(absoluteSource, absoluteDestination, { recursive: true });
}

function ptyFilename(): string {
  if (process.platform === 'win32') return 'rust_pty.dll';
  if (process.platform === 'darwin') return process.arch === 'arm64' ? 'librust_pty_arm64.dylib' : 'librust_pty.dylib';
  return process.arch === 'arm64' ? 'librust_pty_arm64.so' : 'librust_pty.so';
}

function copyPrunedNativeDependencies(): void {
  const sqliteFiles = ['package.json', 'lib/sqlite3.js', 'lib/sqlite3-binding.js', 'lib/trace.js', 'build/Release/node_sqlite3.node'];
  // Bun's dynamic require() resolution needs a real node_modules directory.
  // electron-builder prunes directories with that name, so keep a neutral
  // staging copy that the packaging config maps back to runtime/node_modules.
  for (const destinationRoot of ['node_modules', 'modules']) {
    for (const file of sqliteFiles) copy(`node_modules/sqlite3/${file}`, `${destinationRoot}/sqlite3/${file}`);
    for (const file of ['package.json', 'bindings.js']) copy(`node_modules/bindings/${file}`, `${destinationRoot}/bindings/${file}`);
    for (const file of ['package.json', 'index.js']) copy(`node_modules/file-uri-to-path/${file}`, `${destinationRoot}/file-uri-to-path/${file}`);
  }

  copySqliteVec();
  copyDotAgentsRuntimeDependencies();

  const pty = ptyFilename();
  copy(`node_modules/bun-pty/rust-pty/target/release/${pty}`, `native/${pty}`);
}

/**
 * Stages `@dotagents/sdk` sources and `zod` runtime modules so packaged
 * Electron builds resolve DotAgents tools/hooks directly from the bundled
 * runtime without writing `.sdk/` or `node_modules/` into `.agents/`.
 */
function copyDotAgentsRuntimeDependencies(): void {
  copy('src/shared/dotagents-sdk', 'dotagents-sdk');
  const zodEntries = ['package.json', 'index.js', 'index.cjs', 'v3', 'v4', 'v4-mini', 'mini', 'locales'];
  for (const destinationRoot of ['node_modules', 'modules']) {
    for (const entry of zodEntries) {
      copy(`node_modules/zod/${entry}`, `${destinationRoot}/zod/${entry}`);
    }
  }
}

/**
 * Stages the required sqlite-vec vector-search extension. The JS shim resolves its native binary
 * from a sibling platform package (`sqlite-vec-<os>-<arch>/vec0.<ext>`), so both the shim and the
 * matching platform package must be copied side by side into the runtime node_modules staging dirs.
 * The extension is required at runtime (startup fails without it), so a missing binary is fatal.
 */
function copySqliteVec(): void {
  const os = process.platform === 'win32' ? 'windows' : process.platform;
  const platformPackage = `sqlite-vec-${os}-${process.arch}`;
  const extension = process.platform === 'win32' ? 'dll' : process.platform === 'darwin' ? 'dylib' : 'so';
  for (const destinationRoot of ['node_modules', 'modules']) {
    for (const file of ['package.json', 'index.cjs', 'index.mjs', 'index.d.ts']) {
      copy(`node_modules/sqlite-vec/${file}`, `${destinationRoot}/sqlite-vec/${file}`);
    }
    copy(`node_modules/${platformPackage}/package.json`, `${destinationRoot}/${platformPackage}/package.json`);
    copy(`node_modules/${platformPackage}/vec0.${extension}`, `${destinationRoot}/${platformPackage}/vec0.${extension}`);
  }
}

function copyCopilotRuntime(): void {
  const platformName = process.platform === 'linux' ? 'linux' : process.platform;
  const packageName = `@github/copilot-${platformName}-${process.arch}`;
  copy(`node_modules/${packageName}`, 'copilot');
  if (process.platform !== 'win32') chmodSync(path.join(outputRoot, 'copilot', 'copilot'), 0o755);
}

function normalizeRuntimePath(entry: string): string {
  return entry.replaceAll('\\', '/');
}

function writeManifest(): void {
  const files: Array<{ path: string; bytes: number }> = [];
  for (const entry of new Bun.Glob('**/*').scanSync({ cwd: outputRoot, onlyFiles: true })) {
    const filePath = path.join(outputRoot, entry);
    files.push({ path: normalizeRuntimePath(entry), bytes: Bun.file(filePath).size });
  }
  files.sort((left, right) => right.bytes - left.bytes);
  const totalBytes = files.reduce((total, file) => total + file.bytes, 0);
  const copilotBytes = files.filter((file) => file.path.startsWith('copilot/')).reduce((total, file) => total + file.bytes, 0);
  // node_modules/ is a Bun-resolution staging copy; electron-builder ships modules/ only.
  const coreBytes = files
    .filter((file) => !file.path.startsWith('copilot/') && !file.path.startsWith('node_modules/'))
    .reduce((total, file) => total + file.bytes, 0);
  writeFileSync(
    path.join(outputRoot, 'runtime-manifest.json'),
    `${JSON.stringify({ platform: process.platform, arch: process.arch, bunVersion: Bun.version, totalBytes, coreBytes, copilotBytes, files }, null, 2)}\n`,
  );
  const coreBudgetMiB = process.platform === 'win32' ? 125 : 115;
  if (coreBytes >= coreBudgetMiB * 1024 * 1024) {
    throw new Error(`Desktop core runtime exceeds ${coreBudgetMiB} MiB: ${(coreBytes / 1024 / 1024).toFixed(1)} MiB`);
  }
  if (copilotBytes >= 300 * 1024 * 1024) throw new Error(`Copilot runtime exceeds 300 MiB: ${(copilotBytes / 1024 / 1024).toFixed(1)} MiB`);
}

function runStep(scriptArgs: string[], errorMessage: string): void {
  const result = spawnSync(process.execPath, scriptArgs, { cwd: projectRoot, stdio: 'inherit' });
  if (result.error) throw new Error(errorMessage, { cause: result.error });
  if (result.status !== 0) throw new Error(errorMessage);
}

function buildNativeAddons(): void {
  if (process.platform === 'win32') {
    runStep(['run', 'src/infrastructure/tooling/build-windows-job.ts'], 'Required Windows Job launcher build failed');
  }
  runStep(['run', 'build:harness-fs'], 'Harness native filesystem build failed');
  runStep(['run', 'build:computer-use-helper'], 'Embedded computer-use helper staging failed');
  if (process.platform === 'darwin') {
    runStep(['run', 'build:ambient-native'], 'Ambient capture native build failed');
  }
}

function copyNativeAddons(): void {
  if (process.platform === 'win32') {
    copy('output/native/windows-job/windows-job-launcher.exe', 'native/windows-job-launcher.exe');
    copy('output/native/windows-job/windows-job-launcher.exe.json', 'native/windows-job-launcher.exe.json');
  }
  copy('output/native/harness-fs/harness-fs.node', 'native/harness-fs.node');
  const computerUseHelper = process.platform === 'win32' ? 'lilka-computer-use.exe' : 'lilka-computer-use';
  copy(`output/native/computer-use/${computerUseHelper}`, `native/${computerUseHelper}`);
  if (process.platform !== 'win32') chmodSync(path.join(outputRoot, 'native', computerUseHelper), 0o755);
  if (process.platform === 'darwin') {
    copy('output/native/ambient-capture/ambient-capture.node', 'native/ambient-capture.node');
  }
  if (process.platform === 'linux') {
    copy('output/native/harness-fs/memory-sandbox', 'native/memory-sandbox');
    chmodSync(path.join(outputRoot, 'native/memory-sandbox'), 0o755);
  }
}

async function maybeCompactJs(code: string): Promise<string> {
  if (process.env.LILKA_DESKTOP_DIAGNOSTIC_BUILD === 'true') return code;
  const compact = await transform(code, { loader: 'js', target: 'esnext', minifyIdentifiers: true, minifyWhitespace: true, keepNames: true });
  return compact.code;
}

async function finalizeBundledJs(outputs: ReadonlyArray<{ path: string; text(): Promise<string> }>): Promise<void> {
  const runtimeBindings = `import { fileURLToPath as __lilkaFileURLToPath } from 'node:url';
import { dirname as __lilkaDirname } from 'node:path';
const __lilkaRuntimeUrl = import.meta.url;
const __lilkaRuntimeFilename = __lilkaFileURLToPath(__lilkaRuntimeUrl);
const __lilkaRuntimeDirectory = __lilkaDirname(__lilkaRuntimeFilename);
`;
  const jsOutputs = outputs.filter((artifact) => artifact.path.endsWith('.js'));
  for (const artifact of jsOutputs) {
    const code = await maybeCompactJs(runtimeBindings + (await artifact.text()));
    if (code.includes(projectRoot)) throw new Error(`Desktop bundle contains a build-machine path: ${artifact.path}`);
    writeFileSync(artifact.path, code);
  }
}

async function buildServerEntrypoints(): Promise<ReadonlyArray<{ path: string; text(): Promise<string> }>> {
  const build = await Bun.build({
    entrypoints: [
      path.join(projectRoot, 'src/server/lilka/main.ts'),
      path.join(projectRoot, 'src/server/lilka/messages/outbound/adapters/acp-workspace-mcp.ts'),
      path.join(projectRoot, 'src/server/lilka/messages/outbound/adapters/acp-mcp-proxy.ts'),
      path.join(projectRoot, 'src/server/lilka/messages/outbound/adapters/acp-orchestration-mcp.ts'),
    ],
    outdir: path.join(outputRoot, 'server'),
    target: 'bun',
    format: 'esm',
    define: {
      __dirname: '__lilkaRuntimeDirectory',
      __filename: '__lilkaRuntimeFilename',
      'import.meta.dir': '__lilkaRuntimeDirectory',
      'import.meta.path': '__lilkaRuntimeFilename',
      'import.meta.url': '__lilkaRuntimeUrl',
    },
    minify: { syntax: true, whitespace: true, identifiers: false },
    sourcemap: process.env.LILKA_DESKTOP_DIAGNOSTIC_BUILD === 'true' ? 'external' : 'none',
    external: [
      'electron',
      'sqlite3',
      'sqlite-vec',
      '@huggingface/transformers',
      'onnxruntime-node',
      'onnxruntime-web',
      'sharp',
      '@nestjs/websockets',
      '@nestjs/microservices',
      '@fastify/view',
      '@nestjs/platform-express',
      'class-transformer',
      'class-validator',
    ],
  });
  if (!build.success) {
    for (const log of build.logs) console.error(log);
    process.exit(1);
  }
  return build.outputs;
}

function stageRuntimeAssets(): void {
  const bunName = process.platform === 'win32' ? 'bun.exe' : 'bun';
  copyFileSync(process.execPath, path.join(outputRoot, 'bin', bunName));
  if (process.platform !== 'win32') chmodSync(path.join(outputRoot, 'bin', bunName), 0o755);
  copyPrunedNativeDependencies();
  copyNativeAddons();
  copyCopilotRuntime();
  copy('src/assets/marketplace', 'marketplace');
  copy('node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs', 'server/pdf.worker.mjs');
}

async function main(): Promise<void> {
  buildNativeAddons();
  rmSync(outputRoot, { recursive: true, force: true });
  for (const dir of ['bin', 'server', 'node_modules', 'modules']) mkdirSync(path.join(outputRoot, dir), { recursive: true });

  await finalizeBundledJs(await buildServerEntrypoints());
  stageRuntimeAssets();

  const packageJson = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8')) as { version: string };
  writeFileSync(
    path.join(outputRoot, 'package.json'),
    `${JSON.stringify({ name: 'lilka-desktop-runtime', private: true, type: 'module', version: packageJson.version }, null, 2)}\n`,
  );
  writeManifest();

  console.info(`Desktop runtime created at ${outputRoot}`);
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
