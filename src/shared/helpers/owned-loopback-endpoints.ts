import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync } from 'node:fs';
import type { Server } from 'node:net';
import path from 'node:path';

type PortRow = { role: string; index: number; port: number };
type Manifest = { version: 1; kind: 'owned-loopback-endpoints-v1'; runId: string; root: string; nonce: string; ports: PortRow[]; scope: string };
const leases = new Map<number, symbol>();
const forbiddenPorts = new Set([1234, 1235, 3000, 3001, 5173, 11434]);
const roles = new Set([
  'fixture',
  'backend',
  'work-browser',
  'permissions',
  'cursor-overlay',
  'cdp',
  'inspector',
  'workspace',
  'observability',
  'orchestration',
  'publication',
  'isolation-probe',
  'oauth',
]);
function failure(message: string, cause?: unknown) {
  return Object.assign(new Error(`LOCAL_RESOURCE_CAPACITY_EXCEEDED: ${message}`, cause === undefined ? undefined : { cause }), {
    code: 'LOCAL_RESOURCE_CAPACITY_EXCEEDED',
  });
}
const exact = (value: object, keys: string[]) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
/** Optional launcher-authored policy. No manifest preserves ordinary product networking. */
function manifest(): Manifest | undefined {
  const file = process.env.LILKA_LOOPBACK_ENDPOINT_MANIFEST;
  if (file === undefined) {
    if (process.env.LILKA_LOOPBACK_ENDPOINT_MANIFEST_SHA256 !== undefined || process.env.LILKA_LOOPBACK_ENDPOINT_NONCE !== undefined)
      throw failure('LOOPBACK_MANIFEST_PARTIAL_CONFIGURATION');
    return undefined;
  }
  const sha = process.env.LILKA_LOOPBACK_ENDPOINT_MANIFEST_SHA256,
    nonce = process.env.LILKA_LOOPBACK_ENDPOINT_NONCE,
    runId = process.env.LILKA_HARNESS_RUN_ID,
    data = process.env.LILKA_DATA_DIR;
  if (!path.isAbsolute(file) || !sha || !/^[a-f0-9]{64}$/.test(sha) || !nonce || !/^[a-f0-9]{48}$/.test(nonce) || !runId || !data || !path.isAbsolute(data))
    throw failure('LOOPBACK_MANIFEST_IDENTITY');
  let fd: number | undefined;
  try {
    const root = realpathSync(path.dirname(data)),
      actual = realpathSync(file),
      relative = path.relative(root, actual);
    if (
      !relative ||
      relative === '..' ||
      relative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relative) ||
      actual !== file ||
      path.dirname(realpathSync(data)) !== root
    )
      throw failure('LOOPBACK_MANIFEST_PRIVATE_ROOT');
    if (typeof constants.O_NOFOLLOW !== 'number') throw failure('LOOPBACK_NOFOLLOW_UNAVAILABLE');
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > 65536) throw failure('LOOPBACK_MANIFEST_FILE');
    const buffer = Buffer.alloc(65537);
    let used = 0;
    while (used < buffer.length) {
      const n = readSync(fd, buffer, used, buffer.length - used, null);
      if (n === 0) break;
      used += n;
    }
    if (used > 65536 || used !== stat.size || createHash('sha256').update(buffer.subarray(0, used)).digest('hex') !== sha)
      throw failure('LOOPBACK_MANIFEST_HASH');
    const value = JSON.parse(buffer.subarray(0, used).toString('utf8')) as Manifest;
    if (
      !value ||
      typeof value !== 'object' ||
      !exact(value, ['version', 'kind', 'runId', 'root', 'nonce', 'ports', 'scope']) ||
      value.version !== 1 ||
      value.kind !== 'owned-loopback-endpoints-v1' ||
      value.root !== root ||
      value.runId !== runId ||
      value.nonce !== nonce ||
      typeof value.scope !== 'string' ||
      value.scope.length > 256 ||
      !Array.isArray(value.ports) ||
      value.ports.length < 1 ||
      value.ports.length > 128
    )
      throw failure('LOOPBACK_MANIFEST_SCHEMA');
    const ports = new Set<number>(),
      keys = new Set<string>();
    for (const row of value.ports) {
      if (
        !row ||
        typeof row !== 'object' ||
        !exact(row, ['role', 'index', 'port']) ||
        typeof row.role !== 'string' ||
        !roles.has(row.role) ||
        !Number.isSafeInteger(row.index) ||
        row.index < 0 ||
        row.index >= 128 ||
        !Number.isSafeInteger(row.port) ||
        row.port < 1024 ||
        row.port > 65535 ||
        forbiddenPorts.has(row.port) ||
        ports.has(row.port) ||
        keys.has(`${row.role}:${row.index}`)
      )
        throw failure('LOOPBACK_MANIFEST_PORT');
      ports.add(row.port);
      keys.add(`${row.role}:${row.index}`);
    }
    return value;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'LOCAL_RESOURCE_CAPACITY_EXCEEDED') throw error;
    throw failure('LOOPBACK_MANIFEST_UNAVAILABLE', error);
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
export function configuredOwnedLoopbackPort(role: string): number | undefined {
  const value = manifest();
  if (!value) return undefined;
  const rows = value.ports.filter((row) => row.role === role);
  if (rows.length !== 1) throw failure('LOOPBACK_SINGLETON_ROLE');
  return rows[0].port;
}
/** Lease lasts until the actual listener close event; pool exhaustion never falls back to port0. */
export async function listenOwnedLoopback(server: Server, role: string, host = '127.0.0.1'): Promise<void> {
  if (host !== '127.0.0.1' && host !== '::1') throw failure('LOOPBACK_HOST');
  if (server.listening) throw failure('LOOPBACK_ALREADY_LISTENING');
  const value = manifest(),
    rows = value ? value.ports.filter((row) => row.role === role).sort((a, b) => a.index - b.index) : [{ role, index: 0, port: 0 }];
  if (!rows.length) throw failure('LOOPBACK_ROLE_MISSING');
  for (const row of rows) {
    if (row.port && leases.has(row.port)) continue;
    const token = Symbol(role);
    if (row.port) leases.set(row.port, token);
    const release = () => {
      if (row.port && leases.get(row.port) === token) leases.delete(row.port);
    };
    server.once('close', release);
    try {
      await new Promise<void>((resolve, reject) => {
        const error = (cause: Error) => {
          server.removeListener('listening', ready);
          reject(cause);
        };
        const ready = () => {
          server.removeListener('error', error);
          resolve();
        };
        server.once('error', error);
        server.once('listening', ready);
        try {
          server.listen({ host, port: row.port });
        } catch (cause) {
          server.removeListener('error', error);
          server.removeListener('listening', ready);
          reject(cause);
        }
      });
      return;
    } catch (error) {
      server.removeListener('close', release);
      release();
      if (value && error && typeof error === 'object' && 'code' in error && error.code === 'EADDRINUSE') continue;
      if (value) throw failure('LOOPBACK_BIND_FAILED', error);
      throw error;
    }
  }
  throw failure('LOOPBACK_ROLE_POOL_EXHAUSTED');
}
