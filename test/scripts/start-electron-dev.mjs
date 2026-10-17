import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
import { createRequire } from 'node:module';
import { connect } from 'node:net';
import { resolve } from 'node:path';

const root = process.cwd();
const clientRoot = resolve(root, 'src/client/lilka');
const require = createRequire(import.meta.url);
const electronBinary = require('electron');
const mainOutput = resolve(clientRoot, 'dist-electron-dev/main.js');
const preloadOutput = resolve(clientRoot, 'dist-electron-dev/preload.js');
const overlayPreloadOutput = resolve(clientRoot, 'dist-electron-dev/overlay-preload.js');
const webviewGuestPreloadOutput = resolve(clientRoot, 'dist-electron-dev/webview-guest-preload.js');
let electronProcess;
let rebuildTimer;
let building = false;
let rebuildQueued = false;
let stopping = false;

function run(command, args) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, {
      cwd: root,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.once('error', reject);
    child.once('exit', (code) => (code === 0 ? resolveRun() : reject(new Error(output.trim() || `${command} exited with ${code}`))));
  });
}

async function buildElectron() {
  await run('bun', ['build', '--target=node', '--format=cjs', '--external', 'electron', `--outfile=${mainOutput}`, resolve(clientRoot, 'electron/main.ts')]);
  await run('bun', [
    'build',
    '--target=node',
    '--format=cjs',
    '--external',
    'electron',
    `--outfile=${preloadOutput}`,
    resolve(clientRoot, 'electron/preload.ts'),
  ]);
  await run('bun', [
    'build',
    '--target=node',
    '--format=cjs',
    '--external',
    'electron',
    `--outfile=${overlayPreloadOutput}`,
    resolve(clientRoot, 'electron/overlay-preload.ts'),
  ]);
  await run('bun', [
    'build',
    '--target=node',
    '--format=cjs',
    '--external',
    'electron',
    `--outfile=${webviewGuestPreloadOutput}`,
    resolve(clientRoot, 'electron/webview-guest-preload.ts'),
  ]);
}

function isPortOpen(port) {
  return new Promise((resolvePort) => {
    const socket = connect({ host: 'localhost', port }, () => {
      socket.destroy();
      resolvePort(true);
    });
    socket.once('error', () => resolvePort(false));
    socket.setTimeout(500, () => {
      socket.destroy();
      resolvePort(false);
    });
  });
}

async function waitForVite() {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (await isPortOpen(5173)) return;
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  throw new Error('Timed out waiting for Vite on port 5173');
}

function startElectron() {
  electronProcess = spawn(electronBinary, [mainOutput, '--no-sandbox'], {
    cwd: root,
    env: { ...process.env, VITE_DEV_SERVER_URL: 'http://localhost:5173' },
    stdio: 'inherit',
  });
  electronProcess.once('exit', () => {
    electronProcess = undefined;
  });
}

async function rebuildAndRestart() {
  if (building) {
    rebuildQueued = true;
    return;
  }
  building = true;
  try {
    await buildElectron();
    if (electronProcess) {
      const processToStop = electronProcess;
      const exited = new Promise((resolveExit) => processToStop.once('exit', resolveExit));
      processToStop.kill('SIGTERM');
      await exited;
    }
    if (!stopping) startElectron();
    process.stdout.write('[electron-dev] main/preload rebuilt and Electron restarted\n');
  } catch (error) {
    process.stderr.write(`[electron-dev] rebuild failed: ${error instanceof Error ? error.message : String(error)}\n`);
  } finally {
    building = false;
    if (rebuildQueued) {
      rebuildQueued = false;
      void rebuildAndRestart();
    }
  }
}

await buildElectron();
await waitForVite();
startElectron();
process.stdout.write('[electron-dev] ready; watching Electron sources\n');

const watcher = watch(clientRoot, { recursive: true }, (_event, filename) => {
  if (!filename || (!filename.startsWith('electron/') && filename !== 'types/electron.ts')) return;
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => void rebuildAndRestart(), 100);
});

function shutdown() {
  if (stopping) return;
  stopping = true;
  clearTimeout(rebuildTimer);
  watcher.close();
  electronProcess?.kill('SIGTERM');
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, shutdown);
