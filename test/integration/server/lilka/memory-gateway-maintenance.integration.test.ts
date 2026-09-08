import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

it('rejects unsafe checkpoint locators before maintenance and never claims unsupported runtimes erased data', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const gateway = new ScopedMemoryMcpGateway(
    {} as any,
    {} as any,
    { resolveInstalled: () => ({ version: 'unsupported' }) } as any,
    new MemoryMcpToolPolicyService(),
  );
  const stopped = mock(async (_input: unknown, _authorize: unknown, work: (path: string) => Promise<unknown>) => work('/fixture'));
  gateway.withStoppedStore = stopped as any;
  const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id } };
  const record = { workspaceDirectory: id, ownerDirectory: id, path: 'facts/example.md', body: 'synthetic fact' };
  for (const path of ['../outside.md', '/outside.md', 'facts//x.md', 'facts\\x.md']) {
    await expect(gateway.inspectOperationalCheckpoint(input, { ...record, path }, async () => {})).rejects.toThrow('Invalid');
  }
  for (const body of ['', 'x'.repeat(100_001)]) {
    await expect(gateway.inspectOperationalCheckpoint(input, { ...record, body }, async () => {})).rejects.toThrow('Invalid');
  }
  await expect(gateway.inspectOperationalCheckpoint(input, { ...record, path: `${'folder/'.repeat(30)}fact.md` }, async () => {})).rejects.toThrow('Invalid');
  expect(stopped).not.toHaveBeenCalled();
  expect(await gateway.inspectOperationalCheckpoint(input, record, async () => {})).toEqual({ state: 'unknown', commits: 0, objects: 0 });
  expect(stopped).toHaveBeenCalledTimes(1);
});

it('stops the provider before maintenance, denies reentrant connection and releases the guard after failure', async () => {
  const input = { backend: MemoryBackendKind.INVESTIGATIVE, scope: { type: MemoryStoreScopeType.USER, id: 'fixture' } };
  const order: string[] = [];
  const gateway = new ScopedMemoryMcpGateway(
    {} as any,
    { processKey: () => 'fixture', resolveDataDir: () => '/fixture' } as any,
    {} as any,
    new MemoryMcpToolPolicyService(),
  );
  gateway.disconnect = mock(async () => {
    order.push('stopped');
  });
  gateway.hasStore = mock(async () => true);
  const authorize = async () => {
    order.push('authorized');
  };
  await expect(
    gateway.withStoppedStore(input, authorize, async (path) => {
      expect(path).toBe('/fixture');
      expect(order).toEqual(['authorized', 'stopped', 'authorized', 'authorized']);
      await expect(gateway.listTools({ ...input, access: ['read'] })).rejects.toThrow('stopped for maintenance');
      await expect(gateway.withStoppedStore(input, authorize, async () => {})).rejects.toThrow('already active');
      throw new Error('Fixture maintenance failure');
    }),
  ).rejects.toThrow('Fixture maintenance failure');
  expect((gateway as any).stoppedStores.size).toBe(0);
  expect(await gateway.withStoppedStore(input, authorize, async () => 'recovered')).toBe('recovered');
});

it('never enters maintenance after revocation, failed process exit, missing store or changed location', async () => {
  for (const failure of ['revoked', 'running', 'missing', 'moved']) {
    let directory = '/fixture';
    let authorizations = 0;
    const input = { backend: MemoryBackendKind.INVESTIGATIVE, scope: { type: MemoryStoreScopeType.USER, id: 'fixture' } };
    const gateway = new ScopedMemoryMcpGateway(
      {} as any,
      { processKey: () => 'fixture', resolveDataDir: () => directory } as any,
      {} as any,
      new MemoryMcpToolPolicyService(),
    );
    gateway.disconnect = mock(async () => {
      if (failure === 'running') throw new Error('still running');
    });
    gateway.hasStore = mock(async () => failure !== 'missing');
    const work = mock(async () => {});
    await expect(
      gateway.withStoppedStore(
        input,
        async () => {
          if (++authorizations === 2) {
            if (failure === 'revoked') throw new Error('revoked');
            if (failure === 'moved') directory = '/other';
          }
        },
        work,
      ),
    ).rejects.toThrow();
    expect(work).not.toHaveBeenCalled();
    expect((gateway as any).stoppedStores.size).toBe(0);
  }
});

it('does not reconnect for tool discovery while the same store is under exclusive maintenance', async () => {
  const gateway = new ScopedMemoryMcpGateway({} as any, {} as any, {} as any, new MemoryMcpToolPolicyService());
  const connect = mock(async () => ({ client: { listTools: async () => ({ tools: [] }) } }));
  (gateway as any).connect = connect;
  const input = { backend: MemoryBackendKind.INVESTIGATIVE, scope: { type: MemoryStoreScopeType.USER, id: 'fixture' } };
  let release!: () => void;
  let entered!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const ready = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const maintenance = gateway.withStoreExclusive(input, async () => {
    entered();
    await gate;
  });
  await ready;
  const listing = gateway.listTools({ ...input, access: ['read'] });
  try {
    await Promise.resolve();
    await Promise.resolve();
    expect(connect).not.toHaveBeenCalled();
  } finally {
    release();
    await maintenance;
    await listing;
  }
  expect(connect).toHaveBeenCalledTimes(1);
});

it('blocks reconnection when close returns but the recorded process remains alive', async () => {
  const key = 'investigative:user:fixture';
  const gateway = new ScopedMemoryMcpGateway(
    {} as any,
    { processKey: () => key, resolveDataDir: () => '/unused' } as any,
    {} as any,
    new MemoryMcpToolPolicyService(),
  );
  const close = mock(async () => {
    (gateway as any).clients.delete(key);
  });
  (gateway as any).clients.set(key, { client: { close }, transport: { pid: process.pid } });
  // Uses only kill(pid, 0), never sends a terminating signal to this test runner.
  await expect(gateway.disconnect(key)).rejects.toThrow('still running');
  expect(close).toHaveBeenCalledTimes(1);
  expect((gateway as any).unverifiedExits.get(key)).toBe(process.pid);
  await expect(
    gateway.listTools({ backend: MemoryBackendKind.INVESTIGATIVE, scope: { type: MemoryStoreScopeType.USER, id: 'fixture' }, access: ['read'] }),
  ).rejects.toThrow('still running');
  expect(process.kill(process.pid, 0)).toBe(true);
});
