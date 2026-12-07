import { expect, test } from 'bun:test';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { connect, createServer, type Server, type Socket } from 'node:net';
import path from 'node:path';
import { configuredOwnedLoopbackPort, listenOwnedLoopback } from '@/shared/helpers/owned-loopback-endpoints';

const keys = [
  'LILKA_LOOPBACK_ENDPOINT_MANIFEST',
  'LILKA_LOOPBACK_ENDPOINT_MANIFEST_SHA256',
  'LILKA_LOOPBACK_ENDPOINT_NONCE',
  'LILKA_HARNESS_RUN_ID',
  'LILKA_DATA_DIR',
];
async function fixture() {
  if (!process.env.LILKA_DATA_DIR) throw Error('H01_PRIVATE_REQUIRED');
  const original = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  const root = await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'loopback-role-'));
  await mkdir(path.join(root, 'data'));
  const servers: Server[] = [],
    sockets: Socket[] = [];
  const nonce = randomBytes(24).toString('hex'),
    runId = randomUUID(),
    file = path.join(root, 'endpoints.json');
  const server = () => {
    const value = createServer((socket) => {
      sockets.push(socket);
    });
    servers.push(value);
    return value;
  };
  const close = (value: Server) => new Promise<void>((resolve, reject) => value.close((error) => (error ? reject(error) : resolve())));
  const port = async () => {
    const value = server();
    await new Promise<void>((resolve) => value.listen(0, '127.0.0.1', resolve));
    const n = (value.address() as { port: number }).port;
    await close(value);
    return n;
  };
  const install = async (rows: Array<{ role: string; index: number; port: number }>, mutate?: (value: Record<string, unknown>) => void) => {
    const manifest = { version: 1, kind: 'owned-loopback-endpoints-v1', runId, root, nonce, ports: rows, scope: 'owned test loopback' };
    mutate?.(manifest);
    const bytes = JSON.stringify(manifest);
    await writeFile(file, bytes);
    Object.assign(process.env, {
      LILKA_DATA_DIR: path.join(root, 'data'),
      LILKA_HARNESS_RUN_ID: runId,
      LILKA_LOOPBACK_ENDPOINT_MANIFEST: file,
      LILKA_LOOPBACK_ENDPOINT_MANIFEST_SHA256: createHash('sha256').update(bytes).digest('hex'),
      LILKA_LOOPBACK_ENDPOINT_NONCE: nonce,
    });
  };
  return {
    root,
    server,
    port,
    install,
    close,
    sockets,
    async cleanup() {
      for (const s of sockets) s.destroy();
      await Promise.all(servers.filter((s) => s.listening).map(close));
      for (const key of keys) {
        if (original[key] === undefined) delete process.env[key];
        else process.env[key] = original[key];
      }
      await rm(root, { recursive: true, force: true });
    },
  };
}
test('absent manifest preserves ephemeral loopback; partial policy is rejected before binding', async () => {
  const f = await fixture();
  try {
    for (const key of keys.slice(0, 3)) delete process.env[key];
    const server = f.server();
    expect(configuredOwnedLoopbackPort('backend')).toBeUndefined();
    await listenOwnedLoopback(server, 'workspace');
    expect((server.address() as { port: number }).port).toBeGreaterThan(0);
    await f.close(server);
    process.env.LILKA_LOOPBACK_ENDPOINT_NONCE = 'a'.repeat(48);
    await expect(listenOwnedLoopback(f.server(), 'workspace')).rejects.toThrow('PARTIAL_CONFIGURATION');
  } finally {
    await f.cleanup();
  }
});
test('pool exhaustion keeps listener lease while actual connection close is pending, then reuses the released port', async () => {
  const f = await fixture();
  try {
    const a = await f.port(),
      b = await f.port();
    await f.install([
      { role: 'workspace', index: 0, port: a },
      { role: 'workspace', index: 1, port: b },
    ]);
    const first = f.server(),
      second = f.server(),
      third = f.server();
    await listenOwnedLoopback(first, 'workspace');
    await listenOwnedLoopback(second, 'workspace');
    expect((first.address() as { port: number }).port).toBe(a);
    expect((second.address() as { port: number }).port).toBe(b);
    expect(() => configuredOwnedLoopbackPort('workspace')).toThrow('SINGLETON_ROLE');
    const client = connect(a, '127.0.0.1');
    f.sockets.push(client);
    await new Promise<void>((resolve, reject) => {
      client.once('connect', resolve);
      client.once('error', reject);
    });
    const ending = f.close(first);
    expect(first.listening).toBe(false);
    await expect(listenOwnedLoopback(third, 'workspace')).rejects.toThrow('POOL_EXHAUSTED');
    for (const socket of f.sockets) socket.destroy();
    await ending;
    await listenOwnedLoopback(third, 'workspace');
    expect((third.address() as { port: number }).port).toBe(a);
  } finally {
    await f.cleanup();
  }
});
test('EADDRINUSE only tries other explicit role ports and fails without ephemeral escape', async () => {
  const f = await fixture();
  try {
    const occupied = f.server();
    await new Promise<void>((resolve) => occupied.listen(0, '127.0.0.1', resolve));
    const a = (occupied.address() as { port: number }).port,
      b = await f.port();
    await f.install([
      { role: 'workspace', index: 0, port: a },
      { role: 'workspace', index: 1, port: b },
    ]);
    const server = f.server();
    await listenOwnedLoopback(server, 'workspace');
    expect((server.address() as { port: number }).port).toBe(b);
    await expect(listenOwnedLoopback(f.server(), 'workspace')).rejects.toMatchObject({ code: 'LOCAL_RESOURCE_CAPACITY_EXCEEDED' });
  } finally {
    await f.cleanup();
  }
});
test('private manifest identity/hash/schema/known-port bounds reject before any listener is opened', async () => {
  const f = await fixture();
  try {
    const port = await f.port(),
      row = { role: 'backend', index: 0, port };
    for (const mutate of [
      (m: Record<string, unknown>) => (m.nonce = 'f'.repeat(48)),
      (m: Record<string, unknown>) => (m.root = '/tmp'),
      (m: Record<string, unknown>) => (m.ports = [row, row]),
      (m: Record<string, unknown>) => (m.ports = [{ ...row, role: 'unreviewed' }]),
      (m: Record<string, unknown>) => (m.ports = [{ ...row, port: 11434 }]),
      (m: Record<string, unknown>) => (m.extra = true),
    ]) {
      await f.install([row], mutate);
      const server = f.server();
      await expect(listenOwnedLoopback(server, 'backend')).rejects.toMatchObject({ code: 'LOCAL_RESOURCE_CAPACITY_EXCEEDED' });
      expect(server.listening).toBe(false);
    }
    await f.install([row]);
    expect(configuredOwnedLoopbackPort('backend')).toBe(port);
    process.env.LILKA_LOOPBACK_ENDPOINT_MANIFEST_SHA256 = '0'.repeat(64);
    await expect(listenOwnedLoopback(f.server(), 'backend')).rejects.toThrow('HASH');
  } finally {
    await f.cleanup();
  }
});
