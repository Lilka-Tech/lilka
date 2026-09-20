import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createTRPCClient, httpLink } from '@trpc/client';

const root = process.cwd();
const ownedChildren = new Set();
const runtime = process.env.LILKA_RUNTIME_ROOT ? path.resolve(process.env.LILKA_RUNTIME_ROOT) : path.join(root, 'dist-lilka-runtime');
const manifest = JSON.parse(readFileSync(path.join(runtime, 'runtime-manifest.json'), 'utf8'));
const bun = path.join(runtime, 'bin', process.platform === 'win32' ? 'bun.exe' : 'bun');
const copilot = path.join(runtime, 'copilot', process.platform === 'win32' ? 'copilot.exe' : 'copilot');
const ptyName =
  process.platform === 'win32'
    ? 'rust_pty.dll'
    : process.platform === 'darwin'
      ? process.arch === 'arm64'
        ? 'librust_pty_arm64.dylib'
        : 'librust_pty.dylib'
      : process.arch === 'arm64'
        ? 'librust_pty_arm64.so'
        : 'librust_pty.so';
const temp = mkdtempSync(path.join(tmpdir(), 'lilka desktop runtime '));
const database = path.join(temp, 'existing database.sqlite');
const workspace = path.join(temp, 'workspace with unicode á');
const workspaceFile = path.join(workspace, 'hello.txt');
const siblingFile = path.join(temp, 'outside.txt');
mkdirSync(workspace, { recursive: true });
writeFileSync(workspaceFile, 'runtime boundary ok');
writeFileSync(siblingFile, 'must stay private');
const gitInit = Bun.spawnSync(['git', 'init', '--quiet', workspace]);
if (gitInit.exitCode !== 0) throw new Error(`Could not create smoke Git repository: ${gitInit.stderr.toString()}`);

async function reservePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

const port = await reservePort();
const client = createTRPCClient({
  links: [httpLink({ url: `http://127.0.0.1:${port}/trpc` })],
});

async function validateApplicationBoundary() {
  const project = await client.projectRouter.createProject.mutate({
    name: 'Desktop Runtime Smoke',
    localFolderPath: workspace,
    useRtk: false,
  });
  const projects = await client.projectRouter.queryProjects.query();
  if (!projects.some((candidate) => candidate.id === project.id)) throw new Error('Created project was not readable');

  const pdfPath = path.join(workspace, 'knowledge-marker.pdf');
  writeFileSync(pdfPath, readFileSync(path.join(root, 'test/fixtures/knowledge/marker.pdf')));
  const lab = await client.knowledgeLabsRouter.createLab.mutate({
    projectId: project.id,
    name: 'Runtime PDF',
  });
  const source = await client.knowledgeLabsRouter.addSource.mutate({
    projectId: project.id,
    labId: lab.id,
    sourceType: 'file',
    name: 'PDF marker',
    uri: pdfPath,
  });
  const processed = await client.knowledgeLabsRouter.processSource.mutate({
    projectId: project.id,
    id: source.id,
  });
  if (processed.status !== 'ready') throw new Error('Bundled PDF extraction failed');
  const retrieved = await client.knowledgeLabsRouter.retrieveKnowledge.query({
    projectId: project.id,
    labId: lab.id,
    query: 'FORMAT_PDF_7391',
  });
  if (!retrieved.citations.some((citation) => citation.sourceId === source.id && citation.content.includes('FORMAT_PDF_7391')))
    throw new Error('Bundled PDF content was not retrievable');

  const theme = await client.appearanceThemeRouter.queryActiveAppearanceTheme.query();
  if (!theme) throw new Error('Default appearance theme was not bootstrapped');

  const inside = await client.filesystemRouter.readFile.query({
    path: workspaceFile,
    projectRoot: workspace,
  });
  if (inside.content !== 'runtime boundary ok') throw new Error('Workspace file content did not round-trip');
  let siblingBlocked = false;
  try {
    await client.filesystemRouter.readFile.query({
      path: siblingFile,
      projectRoot: workspace,
    });
  } catch {
    siblingBlocked = true;
  }
  if (!siblingBlocked) throw new Error('Filesystem read escaped the configured project root');

  if (process.platform === 'darwin') {
    const terminal = await client.terminalRouter.createSession.mutate({
      cols: 80,
      rows: 24,
      projectId: project.id,
    });
    await client.terminalRouter.write.mutate({
      sessionId: terminal.id,
      data: 'pwd\n',
    });
    await client.terminalRouter.resize.mutate({
      sessionId: terminal.id,
      cols: 100,
      rows: 30,
    });
    await client.terminalRouter.destroySession.mutate({
      sessionId: terminal.id,
    });
  }
}

async function stop(child) {
  if (child.exitCode !== null) return;
  if (process.platform === 'win32') child.kill();
  else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill();
    }
  }
  const exited = await Promise.race([child.exited.then(() => true), Bun.sleep(5_000).then(() => false)]);
  if (!exited) {
    child.kill('SIGKILL');
    await child.exited;
    throw new Error(`Runtime process ${child.pid} did not stop within five seconds`);
  }
}

async function boot(label) {
  const child = Bun.spawn([bun, path.join(runtime, 'server', 'main.js')], {
    cwd: temp,
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      ...process.env,
      PORT: String(port),
      LILKA_DESKTOP_RUNTIME: 'true',
      LILKA_APP_VERSION: 'runtime-smoke',
      LILKA_DATABASE_PATH: database,
      LILKA_DATA_DIR: path.join(temp, 'runtime-data'),
      LILKA_COMPACT_LOGS: 'true',
      BUN_PTY_LIB: path.join(runtime, 'native', ptyName),
      NODE_PATH: path.join(runtime, 'node_modules'),
      LILKA_COPILOT_CLI_PATH: copilot,
    },
  });
  ownedChildren.add(child);
  const stdoutPromise = new Response(child.stdout).text();
  const stderrPromise = new Response(child.stderr).text();

  const startedAt = Date.now();
  while (Date.now() - startedAt < 45_000) {
    if (child.exitCode !== null) {
      const [stdout, stderr] = await Promise.all([stdoutPromise, stderrPromise]);
      throw new Error(`${label} exited before health:\n${stdout}\n${stderr}`);
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      const health = await response.json();
      if (response.ok && health.product === 'lilka' && health.runtime === 'desktop' && health.version === 'runtime-smoke' && health.database === 'ready') {
        return child;
      }
    } catch {}
    await Bun.sleep(250);
  }
  await stop(child);
  const [stdout, stderr] = await Promise.all([stdoutPromise, stderrPromise]);
  throw new Error(`${label} did not become healthy within 45 seconds:\n${stdout}\n${stderr}`);
}

async function bootDynamic(label) {
  // Validates the dynamic-port path the desktop supervisor uses: reserve a free
  // port, bind the server to it, and confirm the server reports the real bound
  // port through LILKA_DESKTOP_ENDPOINT_FILE.
  const dynamicPort = await reservePort();
  const endpointFile = path.join(temp, `runtime-endpoint-${label}.json`);
  const child = Bun.spawn([bun, path.join(runtime, 'server', 'main.js')], {
    cwd: temp,
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      ...process.env,
      PORT: String(dynamicPort),
      LILKA_DESKTOP_RUNTIME: 'true',
      LILKA_APP_VERSION: 'runtime-smoke',
      LILKA_DATABASE_PATH: database,
      LILKA_DATA_DIR: path.join(temp, 'runtime-data'),
      LILKA_DESKTOP_ENDPOINT_FILE: endpointFile,
      LILKA_COMPACT_LOGS: 'true',
      BUN_PTY_LIB: path.join(runtime, 'native', ptyName),
      NODE_PATH: path.join(runtime, 'node_modules'),
      LILKA_COPILOT_CLI_PATH: copilot,
    },
  });
  ownedChildren.add(child);
  const stdoutPromise = new Response(child.stdout).text();
  const stderrPromise = new Response(child.stderr).text();

  const startedAt = Date.now();
  while (Date.now() - startedAt < 45_000) {
    if (child.exitCode !== null) {
      const [stdout, stderr] = await Promise.all([stdoutPromise, stderrPromise]);
      throw new Error(`${label} exited before endpoint file:\n${stdout}\n${stderr}`);
    }
    if (existsSync(endpointFile)) {
      const endpoint = JSON.parse(readFileSync(endpointFile, 'utf8'));
      if (endpoint.port !== dynamicPort) throw new Error(`Endpoint file reported port ${endpoint.port}, expected ${dynamicPort}`);
      const response = await fetch(`http://127.0.0.1:${endpoint.port}/health`);
      const health = await response.json();
      if (response.ok && health.product === 'lilka' && health.runtime === 'desktop' && health.version === 'runtime-smoke') {
        return { child, port: endpoint.port };
      }
    }
    await Bun.sleep(250);
  }
  await stop(child);
  const [stdout, stderr] = await Promise.all([stdoutPromise, stderrPromise]);
  throw new Error(`${label} did not report a dynamic endpoint within 45 seconds:\n${stdout}\n${stderr}`);
}

try {
  const coreBudgetBytes = (manifest.platform === 'win32' ? 110 : 100) * 1024 * 1024;
  if (manifest.coreBytes >= coreBudgetBytes) throw new Error(`Desktop core runtime exceeds the ${manifest.platform === 'win32' ? 110 : 100} MiB budget`);
  if (manifest.copilotBytes >= 300 * 1024 * 1024) throw new Error('Copilot runtime exceeds the 300 MiB budget');
  // Computer Use native actuation addon ships in runtime/native on every OS and
  // must be loadable by the bundled Bun (macOS delivers real PID/AX actuation;
  // other platforms load a stub reporting isAvailable() === false).
  const computerUseAddon = path.join(runtime, 'native', 'computer-use.node');
  if (!existsSync(computerUseAddon)) throw new Error('Computer Use native addon is missing from the packaged runtime');
  const addonProbe = Bun.spawnSync([
    bun,
    '-e',
    `const m = require(${JSON.stringify(computerUseAddon)}); if (typeof m.ping !== 'function' || typeof m.isAvailable !== 'function') { throw new Error('addon shape'); } console.log(m.ping(), m.isAvailable());`,
  ]);
  if (addonProbe.exitCode !== 0) throw new Error(`Computer Use native addon failed to load: ${addonProbe.stderr.toString()}`);
  const expectAvailable = process.platform === 'darwin' ? 'true' : 'false';
  if (!addonProbe.stdout.toString().includes(expectAvailable)) {
    throw new Error(`Computer Use addon isAvailable() should be ${expectAvailable} on ${process.platform}`);
  }
  const copilotVersion = Bun.spawnSync([copilot, '--version']);
  if (copilotVersion.exitCode !== 0) throw new Error(`Bundled Copilot runtime failed: ${copilotVersion.stderr.toString()}`);
  const fresh = await boot('fresh database');
  await validateApplicationBoundary();
  await stop(fresh);
  const existing = await boot('existing database');
  await stop(existing);
  const dynamic = await bootDynamic('dynamic port');
  await stop(dynamic.child);
  console.info(
    `Desktop runtime smoke passed (core ${(manifest.coreBytes / 1024 / 1024).toFixed(1)} MiB, Copilot ${(manifest.copilotBytes / 1024 / 1024).toFixed(1)} MiB, dynamic port ${dynamic.port})`,
  );
} finally {
  for (const child of ownedChildren) await stop(child);
  try {
    rmSync(temp, { recursive: true, force: true });
  } catch (error) {
    if (process.platform !== 'win32') {
      console.error('Could not remove smoke temp directory', error);
      process.exitCode = 1;
    }
    await Bun.sleep(500);
    try {
      rmSync(temp, { recursive: true, force: true });
    } catch {
      console.warn(`Could not remove smoke temp directory ${temp}`);
    }
  }
}
