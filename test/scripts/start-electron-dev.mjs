import { execFileSync, spawn } from 'node:child_process';
import { watch } from 'node:fs';
import { createRequire } from 'node:module';
import { connect } from 'node:net';
import { resolve } from 'node:path';
import {
  isPidAlive,
  readJsonFileIfPresent,
  removeFileIfPresent,
  resolveDevStackPaths,
  sendSignalToTarget,
  writeJsonFileAtomic,
} from '../../src/infrastructure/tooling/dev-stack-manager.mjs';

const root = process.cwd();
const clientRoot = resolve(root, 'src/client/lilka');
const require = createRequire(import.meta.url);
const electronBinary = require('electron');
const mainOutput = resolve(clientRoot, 'dist-electron-dev/main.js');
const preloadOutput = resolve(clientRoot, 'dist-electron-dev/preload.js');
const webviewGuestPreloadOutput = resolve(clientRoot, 'dist-electron-dev/webview-guest-preload.js');
const vitePort = Number(process.env.LILKA_VITE_PORT ?? 5173);
const watchSources = process.env.LILKA_ELECTRON_WATCH !== 'false';
const initialPpid = process.ppid;
const ownerPid = Number(process.env.LILKA_DEV_OWNER_PID ?? 0);
const windows = process.platform === 'win32';
const stackPaths = process.env.LILKA_DATA_DIR ? resolveDevStackPaths(process.env, root) : null;

let electronProcess;
let rebuildTimer;
let building = false;
let rebuildQueued = false;
let stopping = false;
let watcher;
let parentWatchTimer;

function writeElectronState(proc) {
  if (!stackPaths || !proc?.pid) return;
  writeJsonFileAtomic(stackPaths.electronChildFile, {
    repoRoot: stackPaths.repoRoot,
    pid: proc.pid,
    pgid: windows ? undefined : proc.pid,
    launcherPid: process.pid,
    ownerPid: ownerPid > 1 ? ownerPid : undefined,
    command: `${electronBinary} ${mainOutput}`,
    startedAt: new Date().toISOString(),
  });
}

function clearElectronState(exitedPid) {
  if (!stackPaths) return;
  const current = readJsonFileIfPresent(stackPaths.electronChildFile);
  if (!current || current.launcherPid === process.pid || current.pid === exitedPid) {
    removeFileIfPresent(stackPaths.electronChildFile);
  }
}

function stopElectronTarget(proc, signal = 'SIGTERM') {
  if (!proc?.pid || proc.exitCode !== null) return;
  sendSignalToTarget({ pid: proc.pid, pgid: windows ? undefined : proc.pid }, signal);
}

function forwardFilteredElectronStderr(stderr) {
  if (!stderr) return;
  let buffer = '';
  let suppressTrustStoreBlock = false;
  const isBenignLine = (line) => {
    if (line.includes('trust_store_mac.cc')) {
      suppressTrustStoreBlock = true;
      return true;
    }
    if (suppressTrustStoreBlock) {
      if (line.trim() === '') {
        suppressTrustStoreBlock = false;
        return true;
      }
      if (/^ERROR:\s+/.test(line)) return true;
      suppressTrustStoreBlock = false;
    }
    if (/Electron\[\d+:\d+\]\s+Warning:\s+Window move completed without beginning/.test(line)) {
      return true;
    }
    return false;
  };
  stderr.setEncoding('utf8');
  stderr.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!isBenignLine(line)) process.stderr.write(`${line}\n`);
    }
  });
  stderr.on('end', () => {
    if (buffer && !isBenignLine(buffer)) process.stderr.write(buffer);
  });
}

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
    if (stopping) return;
    if (await isPortOpen(vitePort)) return;
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  throw new Error(`Timed out waiting for Vite on port ${vitePort}`);
}

function startElectron() {
  const launched = spawn(electronBinary, [mainOutput, '--no-sandbox'], {
    cwd: root,
    detached: !windows,
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: `http://localhost:${vitePort}`,
      ELECTRON_DISABLE_SECURITY_WARNINGS: process.env.ELECTRON_DISABLE_SECURITY_WARNINGS ?? 'true',
    },
    stdio: ['inherit', 'inherit', 'pipe'],
  });
  electronProcess = launched;
  writeElectronState(launched);
  forwardFilteredElectronStderr(launched.stderr);
  launched.once('exit', () => {
    clearElectronState(launched.pid);
    if (electronProcess === launched) {
      electronProcess = undefined;
    }
  });
}

async function stopProcessAndWait(proc, graceMs = 2_500) {
  if (!proc?.pid || proc.exitCode !== null) return;
  await new Promise((resolveExit) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolveExit();
    };
    proc.once('exit', finish);
    stopElectronTarget(proc, 'SIGTERM');
    const killTimer = setTimeout(() => {
      if (proc.exitCode === null) stopElectronTarget(proc, 'SIGKILL');
      const fallback = setTimeout(finish, 750);
      fallback.unref();
    }, graceMs);
    killTimer.unref();
  });
}

async function rebuildAndRestart() {
  if (stopping) return;
  if (building) {
    rebuildQueued = true;
    return;
  }
  building = true;
  try {
    await buildElectron();
    if (electronProcess) {
      await stopProcessAndWait(electronProcess, 3_000);
    }
    if (!stopping) startElectron();
    process.stdout.write('[electron-dev] main/preload rebuilt and Electron restarted\n');
  } catch (error) {
    process.stderr.write(`[electron-dev] rebuild failed: ${error instanceof Error ? error.message : String(error)}\n`);
  } finally {
    building = false;
    if (rebuildQueued && !stopping) {
      rebuildQueued = false;
      void rebuildAndRestart();
    }
  }
}

function shutdown(exitCode = 0) {
  if (stopping) return;
  stopping = true;
  clearTimeout(rebuildTimer);
  if (parentWatchTimer) clearInterval(parentWatchTimer);
  watcher?.close();
  const active = electronProcess;
  if (!active?.pid || active.exitCode !== null) {
    clearElectronState(active?.pid);
    process.exit(exitCode);
  }
  void stopProcessAndWait(active, 2_000).finally(() => {
    clearElectronState(active.pid);
    process.exit(exitCode);
  });
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.once(signal, () => shutdown(0));
}

parentWatchTimer = setInterval(() => {
  if (stopping) return;
  const parentDied = initialPpid > 1 && (process.ppid !== initialPpid || !isPidAlive(initialPpid));
  const ownerDied = ownerPid > 1 && !isPidAlive(ownerPid);
  if (parentDied || ownerDied) {
    shutdown(1);
  }
}, 500);
parentWatchTimer.unref();

function findStaleElectronPidsForDataDir() {
  const pids = new Set();
  if (stackPaths) {
    const recorded = readJsonFileIfPresent(stackPaths.electronChildFile);
    if (recorded?.pid && isPidAlive(recorded.pid)) {
      pids.add(recorded.pid);
    }
  }
  if (!windows && process.env.LILKA_DATA_DIR) {
    const userDataMarker = `--user-data-dir=${resolve(process.env.LILKA_DATA_DIR, 'electron')}`;
    try {
      const output = execFileSync('ps', ['-ax', '-o', 'pid=,ppid=,command='], { encoding: 'utf8' });
      const byPid = new Map();
      const matchingParents = new Set();
      for (const line of output.split('\n')) {
        const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);
        if (!match) continue;
        const pid = Number(match[1]);
        const ppid = Number(match[2]);
        const command = match[3];
        byPid.set(pid, { pid, ppid, command });
        if (command.includes(userDataMarker) && ppid > 1) {
          matchingParents.add(ppid);
        }
      }
      for (const parentPid of matchingParents) {
        const parent = byPid.get(parentPid);
        if (parent?.command.includes('dist-electron-dev/main.js')) {
          pids.add(parentPid);
        }
      }
    } catch {
      // Best-effort cleanup when `ps` is unavailable.
    }
  }
  return [...pids];
}

async function reclaimStaleElectronForDataDir() {
  const stalePids = findStaleElectronPidsForDataDir();
  if (stalePids.length === 0) return;
  for (const pid of stalePids) {
    sendSignalToTarget({ pid, pgid: windows ? undefined : pid }, 'SIGTERM');
  }
  const deadline = Date.now() + 2_500;
  while (Date.now() < deadline && stalePids.some((pid) => isPidAlive(pid))) {
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  for (const pid of stalePids) {
    if (isPidAlive(pid)) {
      sendSignalToTarget({ pid, pgid: windows ? undefined : pid }, 'SIGKILL');
    }
  }
  if (stackPaths) removeFileIfPresent(stackPaths.electronChildFile);
  process.stdout.write(`[electron-dev] stopped stale Electron instance (${stalePids.join(', ')}) before launch\n`);
}

await buildElectron();
await waitForVite();
if (stopping) process.exit(0);
await reclaimStaleElectronForDataDir();
startElectron();
process.stdout.write(
  watchSources ? '[electron-dev] ready; watching Electron sources\n' : '[electron-dev] ready; source watch disabled for the frozen test instance\n',
);

if (watchSources) {
  watcher = watch(clientRoot, { recursive: true }, (_event, filename) => {
    if (stopping) return;
    if (!filename || (!filename.startsWith('electron/') && filename !== 'types/electron.ts')) return;
    clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(() => void rebuildAndRestart(), 100);
  });
}
