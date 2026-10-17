import { Database } from 'bun:sqlite';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createTRPCClient, httpLink } from '@trpc/client';
import { developmentEnvironment } from '../../src/infrastructure/tooling/development-environment.mjs';

const root = process.cwd();
const app = process.env.LILKA_PACKAGED_EXECUTABLE ?? path.join(root, 'dist-electron-out/mac-arm64/Lilka.app/Contents/MacOS/Lilka');
const temporary = mkdtempSync(path.join(tmpdir(), 'lilka-daily-dev-smoke-'));
const daily = path.join(temporary, 'daily');
const development = path.join(temporary, 'development');
mkdirSync(daily);
mkdirSync(development);
const children = [];
let logs = '';
async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
function launch(executable, args, env) {
  const child = spawn(executable, args, { cwd: root, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  child.stdout.on('data', (chunk) => {
    logs += chunk;
  });
  child.stderr.on('data', (chunk) => {
    logs += chunk;
  });
  return child;
}
async function until(probe) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    try {
      const value = await probe();
      if (value) return value;
    } catch {}
    if (children.some((child) => child.exitCode !== null)) throw new Error(`Child exited early\n${logs.slice(-6000)}`);
    await Bun.sleep(250);
  }
  throw new Error(`Timed out\n${logs.slice(-6000)}`);
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}
async function evaluate(target, expression) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  try {
    return await new Promise((resolve, reject) => {
      socket.onmessage = (event) => {
        const reply = JSON.parse(event.data);
        if (reply.id !== 1) return;
        if (reply.error || reply.result?.exceptionDetails) reject(new Error(JSON.stringify(reply)));
        else resolve(reply.result.result.value);
      };
      socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
    });
  } finally {
    socket.close();
  }
}
try {
  const port = await freePort();
  const cdp = await freePort();
  const devEnv = developmentEnvironment({ ...process.env, LILKA_DEV_DATA_DIR: development, PORT: String(port), LILKA_COMPACT_LOGS: 'true' });
  // Start development first: a packaged app must still start its own backend.
  launch(process.execPath, ['src/server/lilka/main.ts'], devEnv);
  await until(async () => (await (await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1500) })).json()).database === 'ready');
  launch(app, [], { ...process.env, LILKA_DATA_DIR: daily, LILKA_PERFORMANCE_SMOKE_CDP_PORT: String(cdp) });
  const endpoint = await until(() => JSON.parse(readFileSync(path.join(daily, 'runtime-endpoint.json'), 'utf8')));
  const dailyUrl = endpoint.baseUrl ?? `http://${endpoint.host ?? '127.0.0.1'}:${endpoint.port}`;
  await until(async () => (await (await fetch(`${dailyUrl}/health`, { signal: AbortSignal.timeout(1500) })).json()).database === 'ready');
  assert(!dailyUrl.endsWith(`:${port}`), 'Daily app reused development backend');
  const dailyClient = createTRPCClient({ links: [httpLink({ url: `${dailyUrl}/trpc` })] });
  const devClient = createTRPCClient({ links: [httpLink({ url: `http://127.0.0.1:${port}/trpc` })] });
  const dailyProject = path.join(temporary, 'daily-project');
  const devProject = path.join(temporary, 'dev-project');
  for (const folder of [dailyProject, devProject]) {
    mkdirSync(folder);
    const initialized = Bun.spawnSync(['git', 'init', '--quiet', folder]);
    assert(initialized.exitCode === 0, 'Could not create fixture repository');
  }
  await dailyClient.projectRouter.createProject.mutate({ name: 'daily-isolation-fixture', localFolderPath: dailyProject, useRtk: false });
  await devClient.projectRouter.createProject.mutate({ name: 'development-isolation-fixture', localFolderPath: devProject, useRtk: false });
  for (const [directory, expected, absent] of [
    [daily, 'daily-isolation-fixture', 'development-isolation-fixture'],
    [development, 'development-isolation-fixture', 'daily-isolation-fixture'],
  ]) {
    const database = new Database(path.join(directory, 'lilka.db'), { readonly: true });
    try {
      const names = database
        .query('SELECT name FROM project_entity')
        .all()
        .map((row) => row.name);
      assert(names.includes(expected) && !names.includes(absent), `Project leaked between environments: ${directory}`);
    } finally {
      database.close();
    }
  }
  const target = await until(async () =>
    (await (await fetch(`http://127.0.0.1:${cdp}/json/list`)).json()).find((item) => item.type === 'page' && item.url.startsWith('file:')),
  );
  const renderer = await until(() =>
    evaluate(target, "({ endpoint: window.electronAPI?.localServerUrl, text: document.body?.innerText || '' })").then((value) =>
      value?.endpoint && value.text.length > 20 ? value : null,
    ),
  );
  assert(renderer.endpoint === dailyUrl, 'Renderer did not use its owned backend');
  const result = {
    passed: true,
    dailyPort: endpoint.port,
    developmentPort: port,
    separateDatabases: true,
    rendererConnected: true,
    visibleTextLength: renderer.text.length,
  };
  writeFileSync('/tmp/lilka-daily-development-smoke-result.json', `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result));
} catch (error) {
  console.error(error);
  console.error(logs.slice(-6000));
  process.exitCode = 1;
} finally {
  for (const child of children) {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {}
  }
  await Bun.sleep(1500);
  for (const child of children) {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {}
  }
  rmSync(temporary, { recursive: true, force: true });
}
