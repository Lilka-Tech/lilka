import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const DEV_COMMAND_MARKERS = [
  'src/server/lilka/main.ts',
  'src/server/api/main.ts',
  'run-development.mjs',
  'dev-stack-manager.mjs',
  'supervise-lilka-server.mjs',
  'vite',
  'electron',
];

const PORT_ENV = {
  lilka: 'LILKA_DEV_SERVER_PORT',
  api: 'LILKA_DEV_API_PORT',
  vite: 'LILKA_VITE_PORT',
};

export function resolveDevStackPaths(env = process.env, cwd = process.cwd()) {
  const repoRoot = resolve(cwd);
  const dataDir = env.LILKA_DATA_DIR || env.LILKA_DEV_DATA_DIR || join(repoRoot, 'temp');
  const ports = {
    lilka: Number(env[PORT_ENV.lilka] ?? 3000),
    api: Number(env[PORT_ENV.api] ?? 3001),
    vite: Number(env[PORT_ENV.vite] ?? 5173),
  };
  return {
    repoRoot,
    dataDir,
    ports,
    stateFile: join(dataDir, 'dev-stack.json'),
    supervisorChildFile: join(dataDir, 'supervisor-child.json'),
    electronChildFile: join(dataDir, 'electron-child.json'),
  };
}

export function readJsonFileIfPresent(filePath) {
  try {
    if (!existsSync(filePath)) return null;
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export function writeJsonFileAtomic(filePath, value) {
  mkdirSync(dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(value, null, 2));
  renameSync(temporary, filePath);
}

export function removeFileIfPresent(filePath) {
  try {
    rmSync(filePath, { force: true });
  } catch {}
}

export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

export function sendSignalToTarget({ pid, pgid }, signal = 'SIGTERM') {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    if (Number.isInteger(pgid) && pgid > 0) process.kill(-pgid, signal);
    else process.kill(pid, signal);
    return true;
  } catch {
    return false;
  }
}

export function isKnownDevCommand(command) {
  const normalized = String(command ?? '');
  return DEV_COMMAND_MARKERS.some((marker) => normalized.includes(marker));
}

function safeRealpath(filePath) {
  try {
    return realpathSync(filePath);
  } catch {
    return resolve(String(filePath ?? ''));
  }
}

export function isProcessOwnedByRepoDev(processInfo, repoRoot) {
  if (!processInfo || !isKnownDevCommand(processInfo.command)) return false;
  if (!processInfo.cwd) return false;
  return safeRealpath(processInfo.cwd) === safeRealpath(repoRoot);
}

function readProcessInfo(pid) {
  const output = execFileSync('ps', ['-o', 'ppid=,pgid=,command=', '-p', String(pid)], { encoding: 'utf8' }).trim();
  if (!output) return null;
  const match = output.match(/^(\d+)\s+(\d+)\s+(.*)$/s);
  if (!match) return null;
  let cwd = null;
  try {
    cwd = execFileSync('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], { encoding: 'utf8' })
      .split('\n')
      .find((line) => line.startsWith('n'))
      ?.slice(1);
  } catch {}
  return { pid, ppid: Number(match[1]), pgid: Number(match[2]), command: match[3], cwd };
}

function listenerPids(port) {
  try {
    return execFileSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8' })
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map(Number);
  } catch {
    return [];
  }
}

export async function getDevStackStatus(env = process.env, cwd = process.cwd()) {
  const paths = resolveDevStackPaths(env, cwd);
  const state = readJsonFileIfPresent(paths.stateFile);
  const runnerPid = Number(state?.runnerPid ?? 0);
  const runnerAlive = isPidAlive(runnerPid);

  const occupiedPorts = [];
  const ownedListeners = [];
  const externalListeners = [];

  for (const [label, port] of Object.entries(paths.ports)) {
    for (const pid of listenerPids(port)) {
      const info = readProcessInfo(pid);
      if (!info) continue;
      const owned = isProcessOwnedByRepoDev(info, paths.repoRoot);
      const entry = { label, port, pid: info.pid, ppid: info.ppid, pgid: info.pgid, command: info.command, cwd: info.cwd, owned };
      occupiedPorts.push(entry);
      if (owned) ownedListeners.push(entry);
      else externalListeners.push(entry);
    }
  }

  return {
    paths,
    state: state ?? null,
    runnerPid,
    runnerAlive,
    occupiedPorts,
    ownedListeners,
    externalListeners,
    healthyReusable: runnerAlive && externalListeners.length === 0,
  };
}

export async function stopDevStack(env = process.env, cwd = process.cwd(), options = {}) {
  const graceMs = Number(options.graceMs ?? 1500);
  const excludePids = new Set((options.excludePids ?? []).filter((pid) => Number.isInteger(pid) && pid > 0));
  const status = await getDevStackStatus(env, cwd);
  const stoppedPids = [];

  for (const entry of status.ownedListeners) {
    if (excludePids.has(entry.pid)) continue;
    if (sendSignalToTarget({ pid: entry.pid, pgid: entry.pgid }, 'SIGTERM')) stoppedPids.push(entry.pid);
  }
  if (status.runnerAlive && !excludePids.has(status.runnerPid)) {
    if (sendSignalToTarget({ pid: status.runnerPid, pgid: status.state?.pgid }, 'SIGTERM')) stoppedPids.push(status.runnerPid);
  }

  if (stoppedPids.length > 0) {
    const deadline = Date.now() + graceMs;
    while (Date.now() < deadline) {
      if (stoppedPids.every((pid) => !isPidAlive(pid))) break;
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 25));
    }

    const survivors = stoppedPids.filter((pid) => isPidAlive(pid));
    for (const entry of status.ownedListeners) {
      if (survivors.includes(entry.pid)) sendSignalToTarget({ pid: entry.pid, pgid: entry.pgid }, 'SIGKILL');
    }
    if (survivors.includes(status.runnerPid)) {
      sendSignalToTarget({ pid: status.runnerPid, pgid: status.state?.pgid }, 'SIGKILL');
    }
    const killDeadline = Date.now() + 500;
    while (Date.now() < killDeadline) {
      if (stoppedPids.every((pid) => !isPidAlive(pid))) break;
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 25));
    }
  }

  const after = await getDevStackStatus(env, cwd);
  const portsFree = after.occupiedPorts.length === 0;
  if (portsFree && excludePids.size === 0) removeFileIfPresent(after.paths.stateFile);

  return {
    stoppedPids,
    portsFree,
    remaining: after.occupiedPorts,
    externalListeners: after.externalListeners,
  };
}

export async function reclaimStaleOwnedDevStack(env = process.env, cwd = process.cwd(), options = {}) {
  let status = await getDevStackStatus(env, cwd);

  if (status.externalListeners.length > 0) {
    return { reclaimed: false, reason: 'external-port-conflict', status, stopResult: null };
  }

  if (status.occupiedPorts.length === 0 && !status.state) {
    return { reclaimed: false, reason: 'no-occupied-ports', status, stopResult: null };
  }

  const stopResult = await stopDevStack(env, cwd, options);
  status = await getDevStackStatus(env, cwd);
  return { reclaimed: stopResult.portsFree, reason: stopResult.portsFree ? 'reclaimed' : 'ports-still-busy', status, stopResult };
}
