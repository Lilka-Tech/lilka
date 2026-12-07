import { AsyncLocalStorage } from 'node:async_hooks';

const fixtureNetworkScope = new AsyncLocalStorage();
export function withFixtureEndpointAllocator(allocator, operation) {
  if (!allocator?.take || !allocator?.release || typeof operation !== 'function') throw Error('FIXTURE_NETWORK_SCOPE_REQUIRED');
  return fixtureNetworkScope.run(allocator, operation);
}
export function getFixtureEndpointAllocator() {
  return fixtureNetworkScope.getStore();
}
export async function listenNamedFixture(server, role = 'fixture', { host = '127.0.0.1' } = {}) {
  const allocator = getFixtureEndpointAllocator();
  if (allocator) return listenFixtureEndpoint(server, { allocator, role, host });
  if (process.env.LILKA_LOOPBACK_ENDPOINT_MANIFEST) throw Error('STRICT_FIXTURE_ALLOCATOR_CONTEXT_MISSING');
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen({ host, port: 0, ...(host === '::1' ? { ipv6Only: true } : {}) }, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
  return { host, port: server.address().port, scope: 'qualified legacy dynamic endpoint', released: Promise.resolve() };
}
/** Explicit fixture API, never patches global net/http/Bun APIs. Allocator remains host-owned. */
export async function listenFixtureEndpoint(server, { allocator, role, host = '127.0.0.1' } = {}) {
  if (!allocator?.take || !allocator?.release || !/^[-a-z0-9]{1,48}$/.test(role ?? '') || !['127.0.0.1', '::1'].includes(host) || server.listening)
    throw Error('FIXTURE_ENDPOINT_CAPABILITY_REQUIRED');
  const lease = await allocator.take(role);
  let resolveReleased,
    rejectReleased,
    releaseStarted = false;
  const released = new Promise((resolve, reject) => {
    resolveReleased = resolve;
    rejectReleased = reject;
  });
  released.catch(() => {});
  const release = () => {
    if (!releaseStarted) {
      releaseStarted = true;
      try {
        Promise.resolve(allocator.release(lease)).then(resolveReleased, rejectReleased);
      } catch (error) {
        rejectReleased(error);
      }
    }
    return released;
  };
  const onClose = () => {
    void release();
  };
  server.once('close', onClose);
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      try {
        server.listen({ host, port: lease.port, ...(host === '::1' ? { ipv6Only: true } : {}) }, () => {
          server.removeListener('error', reject);
          resolve();
        });
      } catch (error) {
        server.removeListener('error', reject);
        reject(error);
      }
    });
    if (server.address()?.port !== lease.port) throw Error('FIXTURE_ENDPOINT_BOUND_PORT_MISMATCH');
  } catch (error) {
    server.removeListener('close', onClose);
    if (!server.listening) {
      try {
        await release();
      } catch (cleanup) {
        throw new AggregateError([error, cleanup], 'FIXTURE_BIND_AND_LEASE_RELEASE_FAILED', { cause: error });
      }
    }
    throw error;
  }
  return { ...lease, host, released, scope: 'explicit allocated fixture TCP endpoint; bind race not eliminated' };
}
