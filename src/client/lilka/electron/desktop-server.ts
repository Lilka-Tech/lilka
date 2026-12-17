import { type ChildProcess, spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const LOCAL_SERVER_HOST = '127.0.0.1';
const LOCAL_SERVER_PORT = 3000;
const STARTUP_TIMEOUT_MS = 45_000;

export interface DesktopServerController {
  stop: () => void;
}

function canConnect(): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({
      host: LOCAL_SERVER_HOST,
      port: LOCAL_SERVER_PORT,
    });
    const finish = (connected: boolean) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(connected);
    };
    socket.setTimeout(500);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

async function waitUntilReady(child: ChildProcess, logPath: string): Promise<void> {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await canConnect()) return;
    if (child.exitCode !== null) {
      throw new Error(`The local Lilka server exited with code ${child.exitCode}. Log: ${logPath}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`The local Lilka server was not ready after ${STARTUP_TIMEOUT_MS / 1000}s. Log: ${logPath}`);
}

export async function startDesktopServer(input: {
  isPackaged: boolean;
  resourcesPath: string;
  userDataPath: string;
  logsPath: string;
}): Promise<DesktopServerController> {
  if (!input.isPackaged || (await canConnect())) return { stop: () => undefined };

  const runtimeRoot = path.join(input.resourcesPath, 'runtime');
  const bunExecutable = path.join(runtimeRoot, 'bin', process.platform === 'win32' ? 'bun.exe' : 'bun');
  const serverEntry = path.join(runtimeRoot, 'server', 'main.js');
  if (!existsSync(bunExecutable) || !existsSync(serverEntry)) {
    throw new Error(`Runtime local ausente no pacote (${bunExecutable}, ${serverEntry}).`);
  }

  mkdirSync(input.userDataPath, { recursive: true });
  mkdirSync(input.logsPath, { recursive: true });
  const logPath = path.join(input.logsPath, 'lilka-server.log');
  const logFd = openSync(logPath, 'a');
  const bundledMarketplaceDir = path.join(runtimeRoot, 'marketplace');
  const childEnv: Record<string, string> = {
    NODE_ENV: 'DEV',
    PORT: String(LOCAL_SERVER_PORT),
    LILKA_COMPACT_LOGS: 'true',
    LILKA_LOG_LEVEL: 'warn',
    LILKA_DESKTOP_WORKING_DIRECTORY: input.userDataPath,
    ...(existsSync(bundledMarketplaceDir) ? { LILKA_MARKETPLACE_BUNDLED_ROOT: bundledMarketplaceDir } : {}),
  };
  const child = spawn(bunExecutable, [serverEntry], {
    // Bun resolves the few external runtime modules from cwd. The server moves
    // to userData before bootstrap so application-relative paths stay writable.
    cwd: runtimeRoot,
    env: {
      ...process.env,
      ...childEnv,
    },
    stdio: ['ignore', logFd, logFd],
  });
  closeSync(logFd);

  try {
    await waitUntilReady(child, logPath);
  } catch (error) {
    child.kill('SIGTERM');
    throw error;
  }

  return {
    stop: () => {
      if (child.exitCode === null) child.kill('SIGTERM');
    },
  };
}
