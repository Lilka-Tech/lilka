import { type ChildProcess, spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { createConnection } from 'node:net';
import path from 'node:path';

export const DESKTOP_HOST = '127.0.0.1';
export const DESKTOP_PORT = 3000;
export const DESKTOP_HEALTH_URL = `http://${DESKTOP_HOST}:${DESKTOP_PORT}/health`;
export const DESKTOP_HEALTH_TIMEOUT_MS = 15_000;
export const DESKTOP_STARTUP_TIMEOUT_MS = 45_000;

export interface DesktopHealth {
  product: 'lilka';
  runtime: 'desktop';
  version: string;
  database: 'ready';
}

export interface DesktopRuntimePaths {
  root: string;
  executable: string;
  serverEntry: string;
  ptyLibrary: string;
}

export interface DesktopRuntimeController {
  owned: boolean;
  pid: number | null;
  health: DesktopHealth;
  stop: () => Promise<void>;
}

interface StartDesktopRuntimeOptions {
  resourcesPath: string;
  userDataPath: string;
  logsPath: string;
  version: string;
  platform?: NodeJS.Platform;
  arch?: NodeJS.Architecture;
  fetchImpl?: typeof fetch;
  spawnImpl?: typeof spawn;
  now?: () => number;
  sleep?: (milliseconds: number) => Promise<void>;
  onUnexpectedExit?: (details: { code: number | null; signal: NodeJS.Signals | null; logPath: string }) => void;
}

function ptyFilename(platform: NodeJS.Platform, arch: string): string {
  if (platform === 'win32') return 'rust_pty.dll';
  if (platform === 'darwin') return arch === 'arm64' ? 'librust_pty_arm64.dylib' : 'librust_pty.dylib';
  return arch === 'arm64' ? 'librust_pty_arm64.so' : 'librust_pty.so';
}

export function resolveDesktopRuntimePaths(resourcesPath: string, platform = process.platform, arch = process.arch): DesktopRuntimePaths {
  const root = path.join(resourcesPath, 'runtime');
  return {
    root,
    executable: path.join(root, 'bin', platform === 'win32' ? 'bun.exe' : 'bun'),
    serverEntry: path.join(root, 'server', 'main.js'),
    ptyLibrary: path.join(root, 'native', ptyFilename(platform, arch)),
  };
}

export function isCompatibleDesktopHealth(value: unknown, version?: string): value is DesktopHealth {
  if (!value || typeof value !== 'object') return false;
  const health = value as Partial<DesktopHealth>;
  return (
    health.product === 'lilka' &&
    health.runtime === 'desktop' &&
    health.database === 'ready' &&
    typeof health.version === 'string' &&
    (!version || health.version === version)
  );
}

async function queryHealth(fetchImpl: typeof fetch, version: string): Promise<DesktopHealth | null> {
  try {
    const response = await fetchImpl(DESKTOP_HEALTH_URL, { signal: AbortSignal.timeout(1_000) });
    if (!response.ok) return null;
    const value: unknown = await response.json();
    return isCompatibleDesktopHealth(value, version) ? value : null;
  } catch {
    return null;
  }
}

async function isDesktopPortOccupied(): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ host: DESKTOP_HOST, port: DESKTOP_PORT });
    const finish = (occupied: boolean) => {
      socket.destroy();
      resolve(occupied);
    };
    socket.setTimeout(500);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

function stopOwnedProcess(child: ChildProcess, platform: NodeJS.Platform, spawnImpl: typeof spawn): Promise<void> {
  if (child.exitCode !== null || child.killed || !child.pid) return Promise.resolve();

  const pid = child.pid;
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    child.once('exit', finish);

    if (platform === 'win32') {
      const killer = spawnImpl('taskkill', ['/pid', String(pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
      killer.once('exit', finish);
    } else {
      try {
        process.kill(-pid, 'SIGTERM');
      } catch {
        child.kill('SIGTERM');
      }
    }

    setTimeout(() => {
      if (done) return;
      try {
        if (platform === 'win32') child.kill();
        else process.kill(-pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
      finish();
    }, 5_000);
  });
}

export async function startDesktopRuntime(options: StartDesktopRuntimeOptions): Promise<DesktopRuntimeController> {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const fetchImpl = options.fetchImpl ?? fetch;
  const spawnImpl = options.spawnImpl ?? spawn;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
  const existing = await queryHealth(fetchImpl, options.version);
  if (existing) return { owned: false, pid: null, health: existing, stop: async () => undefined };

  // A responding but incompatible service must never be replaced or killed.
  try {
    await fetchImpl(DESKTOP_HEALTH_URL, { signal: AbortSignal.timeout(1_000) });
    throw new Error(`A porta ${DESKTOP_PORT} está ocupada por outro serviço.`);
  } catch (error) {
    if (error instanceof Error && error.message.includes('ocupada')) throw error;
  }
  if (await isDesktopPortOccupied()) throw new Error(`A porta ${DESKTOP_PORT} está ocupada por outro processo local.`);

  const runtime = resolveDesktopRuntimePaths(options.resourcesPath, platform, arch);
  for (const requiredPath of [runtime.executable, runtime.serverEntry, runtime.ptyLibrary]) {
    if (!existsSync(requiredPath)) throw new Error(`Runtime desktop incompleto: ${requiredPath}`);
  }

  mkdirSync(options.logsPath, { recursive: true });
  mkdirSync(options.userDataPath, { recursive: true });
  const serverLog = createWriteStream(path.join(options.logsPath, 'lilka-server.log'), { flags: 'a' });
  const serverLogPath = path.join(options.logsPath, 'lilka-server.log');
  const child = spawnImpl(runtime.executable, [runtime.serverEntry], {
    cwd: options.userDataPath,
    detached: platform !== 'win32',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      ['PORT']: String(DESKTOP_PORT),
      ['LILKA_DESKTOP_RUNTIME']: 'true',
      ['LILKA_APP_VERSION']: options.version,
      ['LILKA_DESKTOP_PARENT_PID']: String(process.pid),
      ['LILKA_DATABASE_PATH']: path.join(options.userDataPath, 'lilka.db'),
      ['LILKA_COMPACT_LOGS']: 'true',
      ['BUN_PTY_LIB']: runtime.ptyLibrary,
      ['NODE_PATH']: path.join(runtime.root, 'node_modules'),
    },
  });
  child.stdout?.pipe(serverLog, { end: false });
  child.stderr?.pipe(serverLog, { end: false });

  const startedAt = now();
  let ready = false;
  let exit: { code: number | null; signal: NodeJS.Signals | null } | null = null;
  child.once('exit', (code, signal) => {
    exit = { code, signal };
    serverLog.end();
    if (ready) options.onUnexpectedExit?.({ code, signal, logPath: serverLogPath });
  });

  while (now() - startedAt < DESKTOP_STARTUP_TIMEOUT_MS) {
    const health = await queryHealth(fetchImpl, options.version);
    if (health) {
      ready = true;
      return {
        owned: true,
        pid: child.pid ?? null,
        health,
        stop: () => stopOwnedProcess(child, platform, spawnImpl),
      };
    }
    if (exit) {
      throw new Error(`O backend do Lilka encerrou durante a inicialização (${JSON.stringify(exit)}). Consulte ${serverLogPath}.`);
    }
    if (now() - startedAt >= DESKTOP_HEALTH_TIMEOUT_MS && existsSync(path.join(options.userDataPath, 'lilka.db'))) {
      // Existing databases get a clear readiness diagnostic, while the absolute
      // deadline still allows migrations to finish safely.
      serverLog.write(`${JSON.stringify({ event: 'lilka-server-health-slow', elapsedMs: now() - startedAt })}\n`);
    }
    await sleep(250);
  }

  await stopOwnedProcess(child, platform, spawnImpl);
  throw new Error(`O backend do Lilka não ficou pronto em ${DESKTOP_STARTUP_TIMEOUT_MS / 1_000}s. Consulte ${serverLogPath}.`);
}
