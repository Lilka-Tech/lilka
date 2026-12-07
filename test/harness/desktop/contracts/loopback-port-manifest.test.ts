import { expect, test } from 'bun:test';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { listenFixtureEndpoint } from '../fixtures/network/listen.mjs';
import { createHarnessEnvironment } from '../runner/environment.mjs';
import { createLoopbackPortManifest, loopbackManifestSeatbeltRules, validateLoopbackPortManifest } from '../runner/loopback-port-manifest.mjs';
import { createHarnessSupervisor } from '../runner/supervisor.mjs';

test('private manifest exact roles reserve/release/reuse actual IPv4 and IPv6 endpoints; foreign/hash/capacity fail closed', async () => {
  const environment = await createHarnessEnvironment();
  let allocator;
  try {
    allocator = await createLoopbackPortManifest({ environment, roles: { fixture: 1, 'isolation-probe': 1 } });
    const manifest = await validateLoopbackPortManifest({ descriptor: allocator.descriptor, environment });
    expect(manifest.ports).toHaveLength(2);
    expect(loopbackManifestSeatbeltRules(manifest)).not.toContain('localhost:*');
    const server = createServer((s) => s.destroy());
    const endpoint = await listenFixtureEndpoint(server, { allocator, role: 'fixture' });
    expect(server.address().port).toBe(endpoint.port);
    await expect(allocator.take('fixture')).rejects.toThrow('EXHAUSTED');
    await new Promise<void>((r) => server.close(() => r()));
    await endpoint.released;
    const reused = await allocator.take('fixture');
    expect(reused.port).toBe(endpoint.port);
    await expect(allocator.release({ ...reused, nonce: 'foreign' })).rejects.toThrow('FOREIGN');
    await allocator.release(reused);
    await writeFile(allocator.descriptor.path, (await readFile(allocator.descriptor.path, 'utf8')) + ' ');
    await expect(validateLoopbackPortManifest({ descriptor: allocator.descriptor, environment })).rejects.toThrow('HASH');
    await expect(createLoopbackPortManifest({ environment, roles: { tooMany: 129 } })).rejects.toThrow('CAPACITY');
  } finally {
    await allocator?.close();
    await environment.cleanup();
  }
});
test('actual inherited Seatbelt denies arbitrary LIVE IPv4/IPv6 sentinels while explicit endpoint and private Unix work', async () => {
  if (process.platform !== 'darwin') throw Error('NATIVE_MACOS_REQUIRED');
  const environment = await createHarnessEnvironment();
  let allocator, supervisor;
  try {
    allocator = await createLoopbackPortManifest({ environment, roles: { 'isolation-probe': 1 } });
    supervisor = await createHarnessSupervisor({ environment, loopbackAllocator: allocator });
    const proof = await supervisor.proveIsolation();
    expect(proof.loopbackAllowlist.enforced).toBe(true);
    expect(proof.arbitraryLoopbackDenied).toHaveLength(2);
    expect(proof.arbitraryLoopbackDenied.every((x) => x.denied)).toBe(true);
    expect(proof.loopback).toBe(true);
    expect(proof.loopbackIPv6).toBe(true);
    console.log(JSON.stringify({ kind: 'actual-strict-loopback-proof', proof }));
    expect(proof.privateUnix).toBe(true);
    expect(proof.externalDenied).toBe(true);
    const policy = await readFile(environment.root + '/isolation.sb', 'utf8');
    expect(policy).not.toContain('localhost:*');
    const cleanup = await supervisor.close();
    expect(cleanup.remaining).toBe(0);
    expect(cleanup.loopbackReservations.status).toBe('reservations-closed');
  } finally {
    await supervisor?.close();
    await allocator?.close();
    await environment.cleanup();
  }
}, 20000);
test('fixture already-listening guard takes no lease; actual bind rejection releases exactly once', async () => {
  const occupied = createServer((s) => s.destroy());
  await new Promise<void>((resolve, reject) => {
    occupied.once('error', reject);
    occupied.listen(0, '127.0.0.1', resolve);
  });
  const port = occupied.address().port;
  let takes = 0,
    releases = 0;
  const allocator = {
    take: async () => {
      takes++;
      return { port, role: 'fixture', index: 0, nonce: 'owned' };
    },
    release: async () => {
      releases++;
    },
  };
  try {
    await expect(listenFixtureEndpoint(occupied, { allocator, role: 'fixture' })).rejects.toThrow('CAPABILITY_REQUIRED');
    expect(takes).toBe(0);
    const failed = createServer();
    await expect(listenFixtureEndpoint(failed, { allocator, role: 'fixture' })).rejects.toThrow();
    expect(takes).toBe(1);
    expect(releases).toBe(1);
  } finally {
    await new Promise<void>((resolve) => occupied.close(() => resolve()));
  }
});
test('allocator close waits a concurrent release/rebind and leaves no listener behind', async () => {
  const environment = await createHarnessEnvironment();
  let allocator;
  try {
    allocator = await createLoopbackPortManifest({ environment, roles: { fixture: 1 } });
    const lease = await allocator.take('fixture');
    const releasing = allocator.release(lease);
    const closing = allocator.close();
    await releasing;
    expect((await closing).status).toBe('reservations-closed');
    const probe = createServer();
    await new Promise<void>((resolve, reject) => {
      probe.once('error', reject);
      probe.listen(lease.port, '127.0.0.1', resolve);
    });
    await new Promise<void>((resolve) => probe.close(() => resolve()));
  } finally {
    await allocator?.close();
    await environment.cleanup();
  }
});
test('owned close deadline rejects hung callback and never turns late callback into confirmed cleanup', async () => {
  const { closeOwnedLoopbackServer, boundedLoopbackOperation } = await import('../runner/loopback-port-manifest.mjs');
  let callback;
  const hung = {
    listening: true,
    close(done) {
      callback = done;
    },
  };
  await expect(closeOwnedLoopbackServer(hung, { timeoutMs: 20 })).rejects.toThrow('CLOSE_DEADLINE');
  callback();
  await expect(closeOwnedLoopbackServer(hung, { timeoutMs: 20 })).rejects.toThrow('CLOSE_DEADLINE');
  let expired = false,
    release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  await expect(
    boundedLoopbackOperation(() => pending, {
      timeoutMs: 20,
      label: 'TEST',
      onTimeout: () => {
        expired = true;
      },
    }),
  ).rejects.toThrow('TEST_DEADLINE');
  release();
  expect(expired).toBe(true);
});
