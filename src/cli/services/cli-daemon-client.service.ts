import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createTRPCClient, httpLink, type TRPCClient } from '@trpc/client';
import type { AppRouter } from '@/client/lilka/trpc/server';
import type { DesktopHealthResponse } from '@/server/lilka/desktop-health.controller';
import { isAllowedLocalHost } from '@/server/shared/helpers/http/local-origin-policy';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import type { CliGlobalOptions, CliRuntimeHandle } from '../types';

export const CLI_SERVER_ENDPOINT_FILENAME = '.cli-server.json';
export const DESKTOP_RUNTIME_ENDPOINT_FILENAME = 'runtime-endpoint.json';
const DEFAULT_HEALTH_TIMEOUT_MS = 500;

export interface DaemonEndpointRecord {
  host: string;
  port: number;
  pid: number;
  startedAt?: string;
}

export interface DiscoveredDaemon {
  url: string;
  trpcUrl: string;
  host: string;
  port: number;
  pid: number;
  startedAt?: string;
  endpointFile: string;
  health?: DesktopHealthResponse;
}

export interface DiscoverDaemonOptions {
  endpointFile?: string;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
}

export interface CliRuntimeEnvIsolationHandle {
  readonly ephemeralDir: string | null;
  readonly dataDir: string;
  readonly databasePath: string;
  restoreEnv(): void;
}

export interface DaemonOrLocalOptions {
  global: CliGlobalOptions;
  existingRuntime?: CliRuntimeHandle;
  preferDaemon?: boolean;
  endpointFile?: string;
  env?: NodeJS.ProcessEnv;
  bootLocal?: () => Promise<CliRuntimeHandle>;
}

export interface DaemonOrLocalHandlers<T> {
  daemon?: (client: TRPCClient<AppRouter>, info: DiscoveredDaemon) => Promise<T>;
  local: (runtime: CliRuntimeHandle) => Promise<T>;
}

export function resolveCliServerEndpointFile(dataDir?: string): string {
  const baseDir = dataDir ? resolve(dataDir) : resolveLilkaDataDirectory();
  return join(baseDir, CLI_SERVER_ENDPOINT_FILENAME);
}

export async function writeDaemonEndpointFile(endpointFile: string, record: DaemonEndpointRecord): Promise<void> {
  const target = resolve(endpointFile);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, `${JSON.stringify(record)}\n`, { encoding: 'utf8', mode: 0o600 });
  await chmod(target, 0o600).catch(() => undefined);
}

export async function removeDaemonEndpointFile(endpointFile: string, expectedPid?: number): Promise<void> {
  const target = resolve(endpointFile);
  if (expectedPid !== undefined) {
    try {
      const raw = await readFile(target, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DaemonEndpointRecord>;
      if (typeof parsed.pid === 'number' && parsed.pid !== expectedPid) {
        return;
      }
    } catch {
      // Unreadable or already missing: safe to attempt unlink below.
    }
  }
  await unlink(target).catch(() => undefined);
}

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    return code === 'EPERM';
  }
}

function isValidPortNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 65_535;
}

function isValidPidNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function resolveValidEndpointHost(rawHost: unknown): string | null {
  const host = typeof rawHost === 'string' && rawHost.trim() ? rawHost.trim() : '127.0.0.1';
  return isAllowedLocalHost(host) ? host : null;
}

function parseEndpointRecord(raw: string): DaemonEndpointRecord | null {
  try {
    const parsed = JSON.parse(raw) as Partial<DaemonEndpointRecord>;
    if (!parsed || typeof parsed !== 'object') return null;
    const host = resolveValidEndpointHost(parsed.host);
    if (!host || !isValidPortNumber(parsed.port) || !isValidPidNumber(parsed.pid)) return null;
    return {
      host,
      port: parsed.port,
      pid: parsed.pid,
      ...(typeof parsed.startedAt === 'string' ? { startedAt: parsed.startedAt } : {}),
    };
  } catch {
    return null;
  }
}

function formatLoopbackBaseUrl(host: string, port: number): string {
  const normalizedHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  return `http://${normalizedHost}:${port}`;
}

async function probeDaemonHealth(host: string, port: number, timeoutMs: number): Promise<DesktopHealthResponse | null> {
  const normalizedHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  const healthUrl = `http://${normalizedHost}:${port}/health`;
  try {
    const response = await fetch(healthUrl, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as Partial<DesktopHealthResponse>;
    if (body?.product !== 'lilka') return null;
    return body as DesktopHealthResponse;
  } catch {
    return null;
  }
}

function collectCandidateEndpointFiles(dataDir?: string, options: DiscoverDaemonOptions = {}): string[] {
  if (options.endpointFile?.trim()) {
    return [resolve(options.endpointFile.trim())];
  }
  const env = options.env ?? process.env;
  const resolvedDataDir = dataDir ? resolve(dataDir) : env.LILKA_DATA_DIR ? resolve(env.LILKA_DATA_DIR) : resolveLilkaDataDirectory();
  const explicitDesktopEndpoint = env.LILKA_DESKTOP_ENDPOINT_FILE?.trim() ? resolve(env.LILKA_DESKTOP_ENDPOINT_FILE.trim()) : null;
  const defaultDesktopEndpoint = join(resolvedDataDir, DESKTOP_RUNTIME_ENDPOINT_FILENAME);
  const cliEndpoint = resolveCliServerEndpointFile(resolvedDataDir);

  const ordered = dataDir
    ? [cliEndpoint, ...(explicitDesktopEndpoint ? [explicitDesktopEndpoint] : []), defaultDesktopEndpoint]
    : [...(explicitDesktopEndpoint ? [explicitDesktopEndpoint] : []), defaultDesktopEndpoint, cliEndpoint];
  return [...new Set(ordered)];
}

async function probeCandidateEndpointFile(candidateFile: string, timeoutMs: number): Promise<DiscoveredDaemon | null> {
  if (!existsSync(candidateFile)) return null;
  const raw = await readFile(candidateFile, 'utf8').catch(() => null);
  if (raw === null) return null;

  const record = parseEndpointRecord(raw);
  if (!record) {
    await unlink(candidateFile).catch(() => undefined);
    return null;
  }

  if (!isProcessAlive(record.pid)) {
    await removeDaemonEndpointFile(candidateFile, record.pid);
    return null;
  }

  const health = await probeDaemonHealth(record.host, record.port, timeoutMs);
  if (!health) return null;

  const url = formatLoopbackBaseUrl(record.host, record.port);
  return {
    url,
    trpcUrl: `${url}/trpc`,
    host: record.host,
    port: record.port,
    pid: record.pid,
    ...(record.startedAt ? { startedAt: record.startedAt } : {}),
    endpointFile: candidateFile,
    health,
  };
}

/**
 * Discovers a running Lilka CLI or desktop daemon by reading its endpoint file,
 * checking PID liveness, and probing `GET /health`. Stale dead-PID endpoint files
 * are removed safely so subsequent calls do not keep retrying dead processes.
 */
export async function discoverRunningDaemon(dataDir?: string, options: DiscoverDaemonOptions = {}): Promise<DiscoveredDaemon | null> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS;
  const candidates = collectCandidateEndpointFiles(dataDir, options);

  for (const candidateFile of candidates) {
    const discovered = await probeCandidateEndpointFile(candidateFile, timeoutMs);
    if (discovered) return discovered;
  }

  return null;
}

/**
 * Creates a typed HTTP tRPC client targeting a running Lilka daemon's `/trpc` endpoint.
 */
export function createDaemonTrpcClient(trpcUrl: string): TRPCClient<AppRouter> {
  return createTRPCClient<AppRouter>({
    links: [httpLink({ url: trpcUrl })],
  });
}

function resolveBundledHarnessNativePath(): string | null {
  const candidates = [
    resolve(__dirname, '../../native/harness-fs.node'),
    resolve(__dirname, '../../../output/native/harness-fs/harness-fs.node'),
    resolve(process.cwd(), 'output/native/harness-fs/harness-fs.node'),
  ];
  return candidates.find(existsSync) ?? null;
}

const ISOLATED_ENV_KEYS = [
  'LILKA_HEADLESS',
  'LILKA_DISABLE_BACKGROUND_MODEL_SYNC',
  'LILKA_CLI_ALLOW_ANY_WORKSPACE',
  'LILKA_DISABLE_DEFAULT_HOOKS',
  'LILKA_CLI_UNRESTRICTED_FS',
  'LILKA_DATA_DIR',
  'LILKA_DATABASE_PATH',
  'LILKA_AGENTS_HOME',
  'LILKA_MEMORY_USER_ROOT',
  'LILKA_MEMORY_PROJECT_ROOT',
  'LILKA_LOG_LEVEL',
  'LILKA_COMPACT_LOGS',
  'LILKA_HARNESS_FS_PATH',
] as const;

export async function applyCliRuntimeEnvIsolation(
  global: CliGlobalOptions,
  options: { headless?: boolean; defaultLogLevel?: string } = {},
): Promise<CliRuntimeEnvIsolationHandle> {
  const previous = new Map<string, string | undefined>();
  for (const key of ISOLATED_ENV_KEYS) {
    previous.set(key, process.env[key]);
  }

  let ephemeralDir: string | null = null;
  if (global.ephemeral) {
    ephemeralDir = await mkdtemp(join(tmpdir(), 'lilka-cli-'));
    process.env.LILKA_DATA_DIR = join(ephemeralDir, 'data');
    process.env.LILKA_DATABASE_PATH = join(ephemeralDir, 'data', 'lilka.db');
    process.env.LILKA_AGENTS_HOME = join(ephemeralDir, 'agents');
    process.env.LILKA_MEMORY_USER_ROOT = join(ephemeralDir, 'memory', 'users');
    process.env.LILKA_MEMORY_PROJECT_ROOT = join(ephemeralDir, 'memory', 'projects');
  }

  if (global.dataDir) {
    process.env.LILKA_DATA_DIR = resolve(global.dataDir);
    process.env.LILKA_DATABASE_PATH = join(resolve(global.dataDir), 'lilka.db');
  }
  if (global.agentsHome) {
    process.env.LILKA_AGENTS_HOME = resolve(global.agentsHome);
  }

  if (options.headless !== false) {
    process.env.LILKA_HEADLESS = 'true';
  }
  process.env.LILKA_DISABLE_BACKGROUND_MODEL_SYNC = 'true';
  process.env.LILKA_CLI_ALLOW_ANY_WORKSPACE = 'true';
  process.env.LILKA_COMPACT_LOGS = 'true';

  if (global.noHooks) {
    process.env.LILKA_DISABLE_DEFAULT_HOOKS = 'true';
  }
  if (global.unrestrictedFs) {
    process.env.LILKA_CLI_UNRESTRICTED_FS = 'true';
  }

  if (!process.env.LILKA_HARNESS_FS_PATH?.trim()) {
    const nativePath = resolveBundledHarnessNativePath();
    if (nativePath) {
      process.env.LILKA_HARNESS_FS_PATH = nativePath;
    }
  }

  if (global.quiet || global.output === 'json' || global.output === 'ndjson') {
    process.env.LILKA_LOG_LEVEL = 'silent';
  } else if (!process.env.LILKA_LOG_LEVEL) {
    process.env.LILKA_LOG_LEVEL = options.defaultLogLevel ?? 'silent';
  }

  const dataDir = resolveLilkaDataDirectory();
  const databasePath = process.env.LILKA_DATABASE_PATH ? resolve(process.env.LILKA_DATABASE_PATH) : join(dataDir, 'lilka.db');

  return {
    ephemeralDir,
    dataDir,
    databasePath,
    restoreEnv() {
      for (const [key, value] of previous.entries()) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    },
  };
}

/**
 * Executes a CLI operation using the fastest available runtime:
 * 1. If a NestJS runtime is already booted (`existingRuntime`), uses it directly.
 * 2. Else if not `--ephemeral`, `preferDaemon !== false`, a `daemon` handler is provided,
 *    and a healthy daemon is discovered, queries it via HTTP tRPC in milliseconds.
 * 3. Otherwise falls back to booting a local headless CLI runtime (`bootstrapCliRuntime`)
 *    and tearing it down cleanly afterward.
 */
export async function tryWithDaemonOrLocal<T>(options: DaemonOrLocalOptions, handlers: DaemonOrLocalHandlers<T>): Promise<T> {
  if (options.existingRuntime) {
    return handlers.local(options.existingRuntime);
  }

  const canAttachDaemon = !options.global.ephemeral && options.preferDaemon !== false && typeof handlers.daemon === 'function';
  if (canAttachDaemon && handlers.daemon) {
    const discovered = await discoverRunningDaemon(options.global.dataDir, {
      endpointFile: options.endpointFile,
      env: options.env,
    });
    if (discovered) {
      const client = createDaemonTrpcClient(discovered.trpcUrl);
      return handlers.daemon(client, discovered);
    }
  }

  if (options.bootLocal) {
    const runtime = await options.bootLocal();
    try {
      return await handlers.local(runtime);
    } finally {
      await runtime.close().catch(() => undefined);
    }
  }

  const envHandle = await applyCliRuntimeEnvIsolation(options.global);
  let runtime: CliRuntimeHandle | null = null;
  try {
    const { bootstrapCliRuntime } = await import('../bootstrap.js');
    runtime = await bootstrapCliRuntime({ ephemeralDir: envHandle.ephemeralDir });
    return await handlers.local(runtime);
  } finally {
    if (runtime) {
      await runtime.close().catch(() => undefined);
    } else if (envHandle.ephemeralDir) {
      await rm(envHandle.ephemeralDir, { recursive: true, force: true }).catch(() => undefined);
    }
    envHandle.restoreEnv();
  }
}
