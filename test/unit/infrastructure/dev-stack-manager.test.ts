import { afterEach, describe, expect, it } from 'bun:test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  getDevStackStatus,
  isKnownDevCommand,
  isPidAlive,
  isProcessOwnedByRepoDev,
  reclaimStaleOwnedDevStack,
  resolveDevStackPaths,
  stopDevStack,
  writeJsonFileAtomic,
} from '../../../src/infrastructure/tooling/dev-stack-manager.mjs';

const tempDirs = [];
const spawnedChildren = [];

async function reserveEphemeralPort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function makeTempDevEnv(ports) {
  const base = mkdtempSync(path.join(tmpdir(), 'lilka-dev-stack-test-'));
  tempDirs.push(base);
  const dataDir = path.join(base, 'dev-data');
  mkdirSync(dataDir, { recursive: true });
  return {
    base,
    env: {
      ...process.env,
      LILKA_DATA_DIR: dataDir,
      LILKA_DEV_DATA_DIR: dataDir,
      LILKA_DEV_SERVER_PORT: String(ports.lilka),
      LILKA_DEV_API_PORT: String(ports.api),
      LILKA_VITE_PORT: String(ports.vite),
    },
  };
}

async function spawnPortListener({ commandMarker, port, cwd, ignoreSigterm = false }) {
  const script = `
    const { createServer } = require('node:net');
    ${ignoreSigterm ? "process.on('SIGTERM', () => {});" : ''}
    const s = createServer();
    s.listen(${port}, '127.0.0.1', () => {
      console.log('LISTENING');
    });
    setInterval(() => {}, 60000);
  `;
  const child = spawn(process.execPath, ['-e', script, commandMarker], {
    cwd,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  spawnedChildren.push(child);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Listener failed to start')), 5_000);
    child.stdout.on('data', (chunk) => {
      if (String(chunk).includes('LISTENING')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Listener exited early with ${code}`));
    });
  });
  return child;
}

afterEach(() => {
  for (const child of spawnedChildren.splice(0)) {
    try {
      if (child.pid) process.kill(-child.pid, 'SIGKILL');
    } catch {}
    try {
      child.kill('SIGKILL');
    } catch {}
  }
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('dev-stack-manager ownership and lifecycle', () => {
  it('recognizes known repo dev commands only for matching repoRoot/cwd', () => {
    const repoRoot = realpathSync(process.cwd());
    expect(isKnownDevCommand('bun run src/server/lilka/main.ts')).toBe(true);
    expect(isKnownDevCommand('bun run /some/other/app.ts')).toBe(false);

    expect(isProcessOwnedByRepoDev({ pid: 123, ppid: 1, pgid: 123, command: `${process.execPath} src/server/lilka/main.ts`, cwd: repoRoot }, repoRoot)).toBe(
      true,
    );

    expect(isProcessOwnedByRepoDev({ pid: 124, ppid: 1, pgid: 124, command: `${process.execPath} src/server/lilka/main.ts`, cwd: '/tmp' }, repoRoot)).toBe(
      false,
    );

    expect(isProcessOwnedByRepoDev({ pid: 125, ppid: 1, pgid: 125, command: 'node external-app.js', cwd: repoRoot }, repoRoot)).toBe(false);
  });

  it('stops and reclaims repo-owned orphaned listeners even when SIGTERM is ignored', async () => {
    const ports = {
      lilka: await reserveEphemeralPort(),
      api: await reserveEphemeralPort(),
      vite: await reserveEphemeralPort(),
    };
    const { env } = makeTempDevEnv(ports);
    const repoRoot = process.cwd();
    const paths = resolveDevStackPaths(env, repoRoot);

    const orphan = await spawnPortListener({
      commandMarker: 'src/server/lilka/main.ts',
      port: ports.lilka,
      cwd: repoRoot,
      ignoreSigterm: true,
    });

    writeJsonFileAtomic(paths.stateFile, {
      version: 1,
      repoRoot: paths.repoRoot,
      runnerPid: 999_999,
      pgid: orphan.pid,
      ports,
    });

    const before = await getDevStackStatus(env, repoRoot);
    expect(before.runnerAlive).toBe(false);
    expect(before.ownedListeners.some((item) => item.pid === orphan.pid)).toBe(true);

    const reclaim = await reclaimStaleOwnedDevStack(env, repoRoot, { graceMs: 250 });
    expect(reclaim.reclaimed).toBe(true);
    expect(reclaim.stopResult?.portsFree).toBe(true);
    expect(isPidAlive(orphan.pid)).toBe(false);
    expect(existsSync(paths.stateFile)).toBe(false);
  }, 10_000);

  it('refuses to kill unrelated external processes occupying a dev port', async () => {
    const ports = {
      lilka: await reserveEphemeralPort(),
      api: await reserveEphemeralPort(),
      vite: await reserveEphemeralPort(),
    };
    const { env } = makeTempDevEnv(ports);
    const repoRoot = process.cwd();

    const external = await spawnPortListener({
      commandMarker: 'unrelated-external-service',
      port: ports.vite,
      cwd: repoRoot,
    });

    const reclaim = await reclaimStaleOwnedDevStack(env, repoRoot, { graceMs: 250 });
    expect(reclaim.reclaimed).toBe(false);
    expect(reclaim.reason).toBe('external-port-conflict');
    expect(reclaim.status.externalListeners.some((item) => item.pid === external.pid)).toBe(true);
    expect(isPidAlive(external.pid)).toBe(true);
  }, 10_000);

  it('respects excludePids when stopping so an invoking preflight never kills its own runner', async () => {
    const ports = {
      lilka: await reserveEphemeralPort(),
      api: await reserveEphemeralPort(),
      vite: await reserveEphemeralPort(),
    };
    const { env } = makeTempDevEnv(ports);
    const repoRoot = process.cwd();
    const paths = resolveDevStackPaths(env, repoRoot);

    const currentRunner = await spawnPortListener({
      commandMarker: 'src/infrastructure/tooling/run-development.mjs',
      port: ports.api,
      cwd: repoRoot,
    });

    writeJsonFileAtomic(paths.stateFile, {
      version: 1,
      repoRoot: paths.repoRoot,
      runnerPid: currentRunner.pid,
      pgid: currentRunner.pid,
      ports,
    });

    await stopDevStack(env, repoRoot, { graceMs: 200, excludePids: [currentRunner.pid] });
    expect(isPidAlive(currentRunner.pid)).toBe(true);
    expect(existsSync(paths.stateFile)).toBe(true);
  }, 10_000);
});
