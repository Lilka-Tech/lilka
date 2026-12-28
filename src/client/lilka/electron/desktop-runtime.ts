import { type ChildProcess, spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { resolveLilkaDataDirectory } from '../../../server/shared/helpers/lilka-data-directory';
import { configuredOwnedLoopbackPort } from '../../../shared/helpers/owned-loopback-endpoints';
import { resolveDesktopEnvPath } from './resolve-desktop-path';

export const DESKTOP_HOST = '127.0.0.1';
/** Trusted desktop configuration; never populated from renderer/tool arguments. */
export function resolveDesktopPlatformApiOrigin(packaged: boolean, configured = process.env.LILKA_PLATFORM_API_URL): string {
  const value = configured?.trim() || (packaged ? 'https://api.lilka.tech' : 'http://127.0.0.1:3001');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Invalid platform origin');
  }
  if (
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    !['http:', 'https:'].includes(url.protocol) ||
    (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
    throw new Error('Invalid platform origin');
  return url.origin;
}

/** Trusted origin for the first-party coding-agents app. */
export function resolveDesktopCodingAgentsOrigin(packaged: boolean, configured = process.env.LILKA_CODING_AGENTS_API_URL): string {
  const value = configured?.trim() || (packaged ? 'https://coding.lilka.tech' : 'http://127.0.0.1:3003');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Invalid coding agents origin');
  }
  if (
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    !['http:', 'https:'].includes(url.protocol) ||
    (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
    throw new Error('Invalid coding agents origin');
  return url.origin;
}

export const DESKTOP_PORT = 3000;
export const DESKTOP_HEALTH_TIMEOUT_MS = 15_000;
export const DESKTOP_STARTUP_TIMEOUT_MS = 45_000;
export const DESKTOP_RUNTIME_HEALTH_INTERVAL_MS = 2_000;
export const DESKTOP_RUNTIME_HEALTH_TIMEOUT_MS = 5_000;
export const DESKTOP_RUNTIME_HEALTH_FAILURE_LIMIT = 10;
export const DESKTOP_RUNTIME_ACTIVE_GENERATION_FAILURE_LIMIT = 45;
export const DESKTOP_RUNTIME_ACTIVE_GENERATION_GRACE_MS = 120_000;
export const DESKTOP_RUNTIME_SIGTERM_GRACE_MS = 8_000;

/** Base HTTP origin for a given desktop server port (no trailing slash). */
export function desktopBaseUrl(port: number): string {
  return `http://${DESKTOP_HOST}:${port}`;
}

/** Health endpoint for a given desktop server port. */
export function desktopHealthUrl(port: number): string {
  return `${desktopBaseUrl(port)}/health`;
}

/**
 * Reserve a free ephemeral TCP port on the loopback interface and release it
 * immediately, returning the number. The desktop server is then spawned bound
 * to this exact port. This removes the hard dependency on a fixed port (3000)
 * that fails to launch when another process already holds it.
 */
export function reserveLoopbackPort(): Promise<number> {
  const configured = configuredOwnedLoopbackPort('backend');
  if (configured !== undefined) return Promise.resolve(configured);
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, DESKTOP_HOST, () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close((closeError) => {
        if (closeError) reject(closeError);
        else if (port > 0) resolve(port);
        else reject(new Error('Could not reserve an available local port for the Lilka backend.'));
      });
    });
  });
}

export interface DesktopHealth {
  product: 'lilka';
  runtime: 'desktop';
  version: string;
  database: 'ready';
  liveness?: {
    activeGenerations?: number;
    eventLoopLagMs?: number;
  };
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
  /** Port the desktop server is reachable on (dynamic per launch). */
  port: number;
  /** HTTP origin the renderer should target for the local server. */
  baseUrl: string;
  health: DesktopHealth;
  stop: () => Promise<void>;
}

interface StartDesktopRuntimeOptions {
  packaged?: boolean;
  resourcesPath: string;
  userDataPath: string;
  logsPath: string;
  version: string;
  reuseLegacyServer?: boolean;
  platform?: NodeJS.Platform;
  arch?: NodeJS.Architecture;
  fetchImpl?: typeof fetch;
  spawnImpl?: typeof spawn;
  now?: () => number;
  sleep?: (milliseconds: number) => Promise<void>;
  /**
   * Resolves the PATH the server (and, by inheritance, MCP stdio children)
   * should run with. Defaults to {@link resolveDesktopEnvPath}. Injectable so
   * tests never spawn a real login shell.
   */
  resolvePathImpl?: () => string;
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

function isCompatibleScopedCliDaemonHealth(value: unknown, version?: string): value is DesktopHealth {
  if (!value || typeof value !== 'object') return false;
  const health = value as Partial<DesktopHealth> & { runtime?: string };
  return (
    health.product === 'lilka' &&
    (health.runtime === 'desktop' || health.runtime === 'development') &&
    health.database === 'ready' &&
    typeof health.version === 'string' &&
    (!version || health.version === version)
  );
}

function isLocalPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException | null)?.code === 'EPERM';
  }
}

async function queryScopedCliDaemon(
  fetchImpl: typeof fetch,
  userDataPath: string,
  version: string,
): Promise<{ port: number; pid: number; baseUrl: string; health: DesktopHealth } | null> {
  const endpointFile = path.join(userDataPath, '.cli-server.json');
  if (!existsSync(endpointFile)) return null;
  let parsed: { host?: unknown; port?: unknown; pid?: unknown };
  try {
    parsed = JSON.parse(readFileSync(endpointFile, 'utf8')) as { host?: unknown; port?: unknown; pid?: unknown };
  } catch {
    return null;
  }
  const host = typeof parsed.host === 'string' && parsed.host.trim() ? parsed.host.trim() : DESKTOP_HOST;
  const port = typeof parsed.port === 'number' && Number.isInteger(parsed.port) && parsed.port > 0 && parsed.port <= 65_535 ? parsed.port : null;
  const pid = typeof parsed.pid === 'number' && Number.isInteger(parsed.pid) && parsed.pid > 0 ? parsed.pid : null;
  if (!port || !pid || !['127.0.0.1', 'localhost', '::1'].includes(host)) return null;
  if (!isLocalPidAlive(pid)) return null;
  const normalizedHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  const baseUrl = `http://${normalizedHost}:${port}`;
  try {
    const response = await fetchImpl(`${baseUrl}/health`, {
      headers: { 'x-lilka-health-probe': 'desktop' },
      signal: AbortSignal.timeout(DESKTOP_RUNTIME_HEALTH_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const value: unknown = await response.json();
    if (!isCompatibleScopedCliDaemonHealth(value, version)) return null;
    return { port, pid, baseUrl, health: value };
  } catch {
    return null;
  }
}

async function queryHealth(fetchImpl: typeof fetch, version: string, port: number): Promise<DesktopHealth | null> {
  try {
    const response = await fetchImpl(desktopHealthUrl(port), {
      headers: { 'x-lilka-health-probe': 'desktop' },
      signal: AbortSignal.timeout(DESKTOP_RUNTIME_HEALTH_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const value: unknown = await response.json();
    return isCompatibleDesktopHealth(value, version) ? value : null;
  } catch {
    return null;
  }
}

function resolveDesktopHealthFailureLimit(activeGenerations: number): number {
  return activeGenerations > 0 ? DESKTOP_RUNTIME_ACTIVE_GENERATION_FAILURE_LIMIT : DESKTOP_RUNTIME_HEALTH_FAILURE_LIMIT;
}

function shouldApplyDesktopActiveGenerationGrace(lastActiveGenerations: number, lastHealthyAt: number, now: number): boolean {
  if (lastActiveGenerations <= 0 || lastHealthyAt <= 0) return false;
  return now - lastHealthyAt <= DESKTOP_RUNTIME_ACTIVE_GENERATION_GRACE_MS;
}

function resolveDesktopHeartbeatPath(): string {
  if (process.env.LILKA_RUNTIME_HEARTBEAT_FILE?.trim()) return process.env.LILKA_RUNTIME_HEARTBEAT_FILE.trim();
  const databasePath = process.env.LILKA_DATABASE_PATH;
  if (databasePath) return path.join(path.dirname(databasePath), 'runtime-heartbeat.json');
  return path.join(resolveLilkaDataDirectory(), 'runtime-heartbeat.json');
}

function readDesktopGenerationHeartbeat(now = Date.now()): number {
  try {
    const raw = readFileSync(resolveDesktopHeartbeatPath(), 'utf8');
    const parsed = JSON.parse(raw) as { activeGenerations?: number; updatedAt?: number };
    const updatedAt = Number(parsed.updatedAt ?? 0);
    const activeGenerations = Number(parsed.activeGenerations ?? 0);
    if (!Number.isFinite(updatedAt) || now - updatedAt > DESKTOP_RUNTIME_ACTIVE_GENERATION_GRACE_MS) return 0;
    return Number.isFinite(activeGenerations) && activeGenerations > 0 ? activeGenerations : 0;
  } catch {
    return 0;
  }
}

function resolveDesktopActiveGenerationContext(input: { lastActiveGenerations: number; lastHealthyAt: number; probeOk: boolean; now: number }): number {
  const fromHealth = shouldApplyDesktopActiveGenerationGrace(input.lastActiveGenerations, input.lastHealthyAt, input.now) ? input.lastActiveGenerations : 0;
  if (input.probeOk) return fromHealth;
  return Math.max(fromHealth, readDesktopGenerationHeartbeat(input.now));
}

function stopOwnedProcess(child: ChildProcess, platform: NodeJS.Platform, spawnImpl: typeof spawn): Promise<void> {
  if (child.exitCode !== null || child.signalCode != null || !child.pid) return Promise.resolve();

  const pid = child.pid;
  return new Promise((resolve) => {
    let done = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (done) return;
      done = true;
      if (timeout) clearTimeout(timeout);
      child.removeListener('exit', finish);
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

    if (done) return;
    timeout = setTimeout(() => {
      if (done) return;
      try {
        if (platform === 'win32') child.kill();
        else process.kill(-pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
      finish();
    }, DESKTOP_RUNTIME_SIGTERM_GRACE_MS);
  });
}

export async function startDesktopRuntime(options: StartDesktopRuntimeOptions): Promise<DesktopRuntimeController> {
  const platformApiOrigin = resolveDesktopPlatformApiOrigin(options.packaged ?? false);
  const codingAgentsApiOrigin = resolveDesktopCodingAgentsOrigin(options.packaged ?? false);
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const fetchImpl = options.fetchImpl ?? fetch;
  const spawnImpl = options.spawnImpl ?? spawn;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
  // Resolve a login-shell-aware PATH so GUI-launched builds can still locate
  // toolchains (node, python, ...) that MCP stdio servers depend on. This is
  // computed once and injected into the server env, from where it propagates to
  // every spawned MCP child.
  const resolvedPath = (options.resolvePathImpl ?? resolveDesktopEnvPath)();

  // Attach to a compatible CLI daemon running against the exact same data
  // directory (`.cli-server.json`) so CLI and Desktop App share live state.
  const cliDaemon = await queryScopedCliDaemon(fetchImpl, options.userDataPath, options.version);
  if (cliDaemon) {
    return {
      owned: false,
      pid: cliDaemon.pid,
      port: cliDaemon.port,
      baseUrl: cliDaemon.baseUrl,
      health: cliDaemon.health,
      stop: async () => undefined,
    };
  }

  // Backward compatibility: if a compatible Lilka desktop server is already
  // running on the legacy fixed port, reuse it instead of spawning a second
  // one. A responding-but-incompatible service on that port is simply ignored
  // now (we no longer require the port), so an occupied 3000 never blocks us.
  const legacy = options.reuseLegacyServer === false ? null : await queryHealth(fetchImpl, options.version, DESKTOP_PORT);
  if (legacy) return { owned: false, pid: null, port: DESKTOP_PORT, baseUrl: desktopBaseUrl(DESKTOP_PORT), health: legacy, stop: async () => undefined };

  // Reserve a free ephemeral port and bind the server to it. This decouples the
  // desktop backend from any fixed port, so other processes holding 3000 (or any
  // specific port) can no longer prevent the app from launching.
  const port = await reserveLoopbackPort();

  const runtime = resolveDesktopRuntimePaths(options.resourcesPath, platform, arch);
  for (const requiredPath of [runtime.executable, runtime.serverEntry, runtime.ptyLibrary]) {
    if (!existsSync(requiredPath)) throw new Error(`Runtime desktop incompleto: ${requiredPath}`);
  }

  mkdirSync(options.logsPath, { recursive: true });
  mkdirSync(options.userDataPath, { recursive: true });
  const serverLogPath = path.join(options.logsPath, 'lilka-server.log');
  const serverLog = createWriteStream(serverLogPath, { flags: 'a' });
  const startedAt = now();
  let stopping = false;
  let exit: { code: number | null; signal: NodeJS.Signals | null } | null = null;
  let child: ChildProcess;
  const crashTimes: number[] = [];
  let healthFailures = 0;
  let healthTimer: ReturnType<typeof setTimeout> | undefined;
  let replacingUnresponsiveChild = false;
  let restartScheduled = false;
  let lastActiveGenerations = 0;
  let lastHealthyAt = 0;

  const recordFailureAndBackoff = (details: { code: number | null; signal: NodeJS.Signals | null }): number => {
    const cutoff = now() - 10 * 60_000;
    crashTimes.push(now());
    while ((crashTimes[0] ?? Number.POSITIVE_INFINITY) < cutoff) crashTimes.shift();
    if (crashTimes.length === 4) options.onUnexpectedExit?.({ ...details, logPath: serverLogPath });
    return Math.min(30_000, 500 * 2 ** Math.min(crashTimes.length - 1, 6));
  };

  const launch = (): ChildProcess => {
    const childEnv: Record<string, string> = {
      PATH: resolvedPath,
      PORT: String(port),
      LILKA_DESKTOP_RUNTIME: 'true',
      LILKA_APP_VERSION: options.version,
      LILKA_PLATFORM_API_URL: platformApiOrigin,
      LILKA_CODING_AGENTS_API_URL: codingAgentsApiOrigin,
      LILKA_DESKTOP_PARENT_PID: String(process.pid),
      LILKA_DATA_DIR: options.userDataPath,
      LILKA_DATABASE_PATH: process.env.LILKA_DATABASE_PATH ? path.resolve(process.env.LILKA_DATABASE_PATH) : path.join(options.userDataPath, 'lilka.db'),
      LILKA_DESKTOP_ENDPOINT_FILE: path.join(options.userDataPath, 'runtime-endpoint.json'),
      LILKA_COMPACT_LOGS: 'true',
      BUN_PTY_LIB: runtime.ptyLibrary,
      NODE_PATH: path.join(runtime.root, 'node_modules'),
      LILKA_COPILOT_CLI_PATH: path.join(runtime.root, 'copilot', process.platform === 'win32' ? 'copilot.exe' : 'copilot'),
      LILKA_COMPUTER_USE_PATH: path.join(runtime.root, 'native', platform === 'win32' ? 'lilka-computer-use.exe' : 'lilka-computer-use'),
    };
    const next = spawnImpl(runtime.executable, [runtime.serverEntry], {
      cwd: options.userDataPath,
      detached: platform !== 'win32',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        ...childEnv,
      },
    });
    next.stdout?.pipe(serverLog, { end: false });
    next.stderr?.pipe(serverLog, { end: false });
    next.once('exit', (code, signal) => {
      exit = { code, signal };
      if (stopping || replacingUnresponsiveChild || child !== next) return;
      const backoffMs = recordFailureAndBackoff({ code, signal });
      serverLog.write(
        `${JSON.stringify({ event: 'lilka-server-exited', code, signal, bunVersion: process.versions.bun ?? null, crashesInWindow: crashTimes.length })}\n`,
      );
      restartScheduled = true;
      setTimeout(() => {
        if (stopping) return;
        exit = null;
        child = launch();
        restartScheduled = false;
        serverLog.write(`${JSON.stringify({ event: 'lilka-server-restarting', backoffMs, pid: child.pid ?? null })}\n`);
      }, backoffMs);
    });
    return next;
  };
  child = launch();

  const monitorHealth = async (): Promise<void> => {
    if (stopping) return;
    const monitoredChild = child;
    const health = restartScheduled ? null : await queryHealth(fetchImpl, options.version, port);
    if (stopping) return;
    if (child !== monitoredChild || restartScheduled) {
      healthFailures = 0;
      lastActiveGenerations = 0;
      lastHealthyAt = 0;
    } else if (health) {
      healthFailures = 0;
      lastHealthyAt = now();
      lastActiveGenerations = Math.max(0, health.liveness?.activeGenerations ?? 0);
    } else {
      healthFailures += 1;
    }

    const activeGenerations = resolveDesktopActiveGenerationContext({
      lastActiveGenerations,
      lastHealthyAt,
      probeOk: Boolean(health),
      now: now(),
    });
    const failureLimit = resolveDesktopHealthFailureLimit(activeGenerations);

    if (healthFailures >= failureLimit && child === monitoredChild && !restartScheduled) {
      replacingUnresponsiveChild = true;
      const backoffMs = recordFailureAndBackoff({ code: null, signal: null });
      serverLog.write(
        `${JSON.stringify({
          event: 'lilka-server-unresponsive',
          pid: monitoredChild.pid ?? null,
          failedHealthChecks: healthFailures,
          failureLimit,
          activeGenerations,
          backoffMs,
        })}\n`,
      );
      await stopOwnedProcess(monitoredChild, platform, spawnImpl);
      if (!stopping && child === monitoredChild) {
        await sleep(backoffMs);
        exit = null;
        child = launch();
        serverLog.write(`${JSON.stringify({ event: 'lilka-server-restarted-after-health-failure', pid: child.pid ?? null, backoffMs })}\n`);
      }
      replacingUnresponsiveChild = false;
      healthFailures = 0;
      lastActiveGenerations = 0;
      lastHealthyAt = 0;
    }

    if (!stopping) healthTimer = setTimeout(() => void monitorHealth(), DESKTOP_RUNTIME_HEALTH_INTERVAL_MS);
  };

  while (now() - startedAt < DESKTOP_STARTUP_TIMEOUT_MS) {
    const health = await queryHealth(fetchImpl, options.version, port);
    if (health) {
      healthTimer = setTimeout(() => void monitorHealth(), DESKTOP_RUNTIME_HEALTH_INTERVAL_MS);
      return {
        owned: true,
        pid: child.pid ?? null,
        port,
        baseUrl: desktopBaseUrl(port),
        health,
        stop: async () => {
          stopping = true;
          if (healthTimer) clearTimeout(healthTimer);
          await stopOwnedProcess(child, platform, spawnImpl);
          serverLog.end();
        },
      };
    }
    if (exit && !restartScheduled) {
      throw new Error(`The Lilka backend exited during startup (${JSON.stringify(exit)}). See ${serverLogPath}.`);
    }
    if (now() - startedAt >= DESKTOP_HEALTH_TIMEOUT_MS && existsSync(path.join(options.userDataPath, 'lilka.db'))) {
      // Existing databases get a clear readiness diagnostic, while the absolute
      // deadline still allows migrations to finish safely.
      serverLog.write(`${JSON.stringify({ event: 'lilka-server-health-slow', elapsedMs: now() - startedAt })}\n`);
    }
    await sleep(250);
  }

  await stopOwnedProcess(child, platform, spawnImpl);
  throw new Error(`The Lilka backend was not ready after ${DESKTOP_STARTUP_TIMEOUT_MS / 1_000}s. See ${serverLogPath}.`);
}
