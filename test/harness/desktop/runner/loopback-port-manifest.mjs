import { createHash, randomBytes } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { BLOCKED_LOCAL_SERVICE_PORTS } from './local-endpoints.mjs';

const MAX_PORTS = 128,
  MAX_BYTES = 65536;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
export function boundedLoopbackOperation(operation, { timeoutMs = 3000, label = 'OPERATION', onTimeout = () => {} } = {}) {
  let timer;
  const pending = Promise.resolve().then(operation);
  return Promise.race([
    pending,
    new Promise((_, reject) => {
      timer = setTimeout(() => {
        try {
          onTimeout();
        } catch {}
        reject(Error('LOOPBACK_' + label + '_DEADLINE'));
      }, timeoutMs);
    }),
  ]).finally(() => clearTimeout(timer));
}
const ownedSockets = new WeakMap();
function ownedServer() {
  const server = createServer((socket) => {
    const sockets = ownedSockets.get(server);
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    socket.destroy();
  });
  ownedSockets.set(server, new Set());
  return server;
}
async function listen(server, options) {
  let expired = false;
  try {
    await boundedLoopbackOperation(
      () =>
        new Promise((resolve, reject) => {
          server.once('error', reject);
          server.listen(options, () => {
            server.removeListener('error', reject);
            if (expired) {
              server.close(() => {});
              reject(Error('LOOPBACK_LATE_LISTEN'));
            } else resolve();
          });
        }),
      {
        label: 'LISTEN',
        onTimeout: () => {
          expired = true;
          for (const socket of ownedSockets.get(server) ?? []) socket.destroy();
          try {
            server.close(() => {});
          } catch {}
        },
      },
    );
  } catch (error) {
    expired = true;
    throw error;
  }
}
const closes = new WeakMap();
export function closeOwnedLoopbackServer(server, { timeoutMs = 3000 } = {}) {
  if (closes.has(server)) return closes.get(server);
  if (!server.listening) return Promise.resolve();
  const done = boundedLoopbackOperation(
    () =>
      new Promise((resolve, reject) => {
        for (const socket of ownedSockets.get(server) ?? []) socket.destroy();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
    {
      timeoutMs,
      label: 'CLOSE',
      onTimeout: () => {
        for (const socket of ownedSockets.get(server) ?? []) socket.destroy();
      },
    },
  );
  closes.set(server, done);
  return done;
}
const close = closeOwnedLoopbackServer;
function validateRoles(roles) {
  if (!roles || Object.getPrototypeOf(roles) !== Object.prototype) throw Error('LOOPBACK_ROLES_INVALID');
  const entries = Object.entries(roles);
  if (
    !entries.length ||
    entries.length > 32 ||
    entries.some(([name, count]) => !/^[-a-z0-9]{1,48}$/.test(name) || !Number.isSafeInteger(count) || count < 1) ||
    entries.reduce((sum, [, count]) => sum + count, 0) > MAX_PORTS
  )
    throw Error('LOOPBACK_ROLE_CAPACITY');
  return entries;
}
/** Host-side reservations exist BEFORE immutable OS policy. Consumers explicitly take a role. */
export async function createLoopbackPortManifest({ environment, roles }) {
  const entries = validateRoles(roles);
  if (!environment?.runId || environment.env?.LILKA_HARNESS_RUN_ID !== environment.runId) throw Error('LOOPBACK_PRIVATE_RUN_REQUIRED');
  const root = await realpath(environment.root),
    nonce = randomBytes(24).toString('hex'),
    reservations = [];
  const setupDeadline = Date.now() + 15000;
  const pendingOperations = new Set();
  let closed = false,
    closing;
  const track = (operation) => {
    const task = operation();
    pendingOperations.add(task);
    task.then(
      () => pendingOperations.delete(task),
      () => pendingOperations.delete(task),
    );
    return task;
  };
  try {
    for (const [role, count] of entries)
      for (let index = 0; index < count; index++) {
        if (Date.now() > setupDeadline) throw Error('LOOPBACK_SETUP_DEADLINE');
        let pair;
        for (let attempt = 0; attempt < 16; attempt++) {
          const v4 = ownedServer(),
            v6 = ownedServer();
          try {
            await listen(v4, { host: '127.0.0.1', port: 0 });
            const port = v4.address().port;
            if (BLOCKED_LOCAL_SERVICE_PORTS.includes(port)) throw Error('LOOPBACK_BLOCKED_PORT_COLLISION');
            await listen(v6, { host: '::1', port, ipv6Only: true });
            pair = { role, index, port, servers: [v4, v6], taken: false, poisoned: false };
            break;
          } catch (error) {
            await Promise.allSettled([close(v4), close(v6)]);
            if (attempt === 15) throw error;
          }
        }
        reservations.push(pair);
      }
    const manifest = {
      version: 1,
      kind: 'owned-loopback-endpoints-v1',
      runId: environment.runId,
      root,
      nonce,
      ports: reservations.map(({ role, index, port }) => ({ role, index, port })),
      scope: 'exact IPv4/IPv6 loopback TCP ports; no wildcard or external egress',
    };
    const bytes = JSON.stringify(manifest) + '\n';
    if (Buffer.byteLength(bytes) > MAX_BYTES) throw Error('LOOPBACK_MANIFEST_BYTES');
    const file = path.join(root, 'loopback-endpoints.json');
    await writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
    if (environment.paths?.artifacts) {
      const rel = path.relative(root, path.resolve(environment.paths.artifacts));
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw Error('LOOPBACK_ARTIFACT_SCOPE');
      await mkdir(environment.paths.artifacts, { recursive: true });
      await writeFile(path.join(environment.paths.artifacts, 'loopback-endpoints.json'), bytes, { flag: 'wx', mode: 0o600 });
    }
    const descriptor = Object.freeze({ path: file, sha256: hash(bytes), runId: manifest.runId, root, nonce });
    return {
      descriptor,
      manifest: structuredClone(manifest),
      take(role) {
        return track(async () => {
          if (closed) throw Error('LOOPBACK_ALLOCATOR_CLOSED');
          const slot = reservations.find((row) => row.role === role && !row.taken && !row.poisoned);
          if (!slot) throw Error('LOOPBACK_ROLE_EXHAUSTED:' + role);
          slot.taken = true;
          await Promise.all(slot.servers.map(close));
          return Object.freeze({ role: slot.role, index: slot.index, port: slot.port, nonce });
        });
      },
      release(lease) {
        return track(async () => {
          if (closed) return;
          if (lease?.nonce !== nonce) throw Error('LOOPBACK_LEASE_FOREIGN');
          const slot = reservations.find((row) => row.role === lease.role && row.index === lease.index && row.port === lease.port);
          if (!slot?.taken || slot.releasing) throw Error('LOOPBACK_LEASE_NOT_ACTIVE');
          slot.releasing = true;
          const v4 = ownedServer(),
            v6 = ownedServer();
          try {
            await listen(v4, { host: '127.0.0.1', port: slot.port });
            await listen(v6, { host: '::1', port: slot.port, ipv6Only: true });
            if (closed) {
              await Promise.all([close(v4), close(v6)]);
              return;
            }
            slot.servers = [v4, v6];
            slot.taken = false;
          } catch (error) {
            slot.poisoned = true;
            await Promise.allSettled([close(v4), close(v6)]);
            throw Error('LOOPBACK_LEASE_REACQUIRE_FAILED', { cause: error });
          } finally {
            slot.releasing = false;
          }
        });
      },
      close() {
        if (closing) return closing;
        closed = true;
        closing = (async () => {
          const operations = await boundedLoopbackOperation(() => Promise.allSettled([...pendingOperations]), { timeoutMs: 5000, label: 'PENDING_CLOSE' });
          const results = await Promise.allSettled(reservations.flatMap((row) => row.servers.map(close)));
          if (reservations.some((row) => row.poisoned) || [...operations, ...results].some((row) => row.status === 'rejected'))
            throw Error('LOOPBACK_RESERVATION_CLOSE_FAILED');
          return { status: 'reservations-closed', reserved: reservations.length, handedOff: reservations.filter((row) => row.taken).length };
        })();
        return closing;
      },
    };
  } catch (error) {
    await Promise.allSettled(reservations.flatMap((row) => row.servers.map(close)));
    throw error;
  }
}
export async function validateLoopbackPortManifest({ descriptor, environment }) {
  if (
    !descriptor ||
    descriptor.runId !== environment.runId ||
    descriptor.root !== (await realpath(environment.root)) ||
    typeof descriptor.path !== 'string' ||
    !/^[a-f0-9]{64}$/.test(descriptor.sha256 ?? '')
  )
    throw Error('LOOPBACK_MANIFEST_IDENTITY');
  const stat = await lstat(descriptor.path),
    actual = await realpath(descriptor.path),
    rel = path.relative(descriptor.root, actual);
  if (stat.isSymbolicLink() || !stat.isFile() || stat.size > MAX_BYTES || !rel || rel.startsWith('..') || path.isAbsolute(rel))
    throw Error('LOOPBACK_MANIFEST_PRIVATE_FILE');
  const bytes = await readFile(actual);
  if (bytes.length > MAX_BYTES || hash(bytes) !== descriptor.sha256) throw Error('LOOPBACK_MANIFEST_HASH');
  const m = JSON.parse(bytes.toString());
  if (
    m.version !== 1 ||
    m.kind !== 'owned-loopback-endpoints-v1' ||
    m.runId !== descriptor.runId ||
    m.root !== descriptor.root ||
    m.nonce !== descriptor.nonce ||
    !/^[a-f0-9]{48}$/.test(m.nonce) ||
    !Array.isArray(m.ports) ||
    !m.ports.length ||
    m.ports.length > MAX_PORTS
  )
    throw Error('LOOPBACK_MANIFEST_SCHEMA');
  const seen = new Set(),
    keys = new Set();
  for (const row of m.ports) {
    if (
      typeof row.role !== 'string' ||
      !/^[-a-z0-9]{1,48}$/.test(row.role) ||
      !Number.isSafeInteger(row.index) ||
      row.index < 0 ||
      row.index >= MAX_PORTS ||
      !Number.isSafeInteger(row.port) ||
      row.port < 1024 ||
      row.port > 65535 ||
      BLOCKED_LOCAL_SERVICE_PORTS.includes(row.port) ||
      seen.has(row.port) ||
      keys.has(`${row.role}:${row.index}`)
    )
      throw Error('LOOPBACK_MANIFEST_PORT');
    seen.add(row.port);
    keys.add(`${row.role}:${row.index}`);
  }
  return { ...m, path: actual, sha256: descriptor.sha256 };
}
export function loopbackManifestSeatbeltRules(manifest) {
  if (!manifest?.ports?.length) throw Error('LOOPBACK_MANIFEST_REQUIRED');
  return manifest.ports
    .map(
      ({ port }) =>
        `(allow network-inbound (local ip "localhost:${port}"))\n(allow network-outbound (remote ip "localhost:${port}"))\n(allow network-bind (local ip "localhost:${port}"))`,
    )
    .join('\n');
}
