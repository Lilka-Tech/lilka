import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { MemoryStoreOperationQueue } from '@/server/lilka/memories/domain/services/memory-store-operation-queue';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

it('serializes one store, permits independent stores, and releases after failure', async () => {
  const queue = new MemoryStoreOperationQueue();
  const hold = deferred();
  const started = deferred();
  const events: string[] = [];
  const first = queue.run('A', async () => {
    events.push('first');
    started.resolve();
    await queue.run('A', async () => {
      events.push('nested');
    });
    await expect(queue.run('B', async () => {})).rejects.toThrow('cannot change stores');
    await hold.promise;
    throw new Error('Expected failure');
  });
  const failure = first.catch((error) => error as Error);
  await started.promise;
  const second = queue.run('A', async () => {
    events.push('second');
  });
  await queue.run('B', async () => {
    events.push('independent');
  });
  expect(events).not.toContain('second');
  hold.resolve();
  expect((await failure)?.message).toBe('Expected failure');
  await second;
  expect(events).toEqual(['first', 'nested', 'independent', 'second']);
});

it('rechecks queued gateway authorization before native SQLite writes', async () => {
  const callTool = mock(async () => ({ total: 0, records: [] }));
  const write = mock(async () => ({}));
  const gateway = new ScopedMemoryMcpGateway({ list: callTool, write } as any, {} as any, new MemoryMcpToolPolicyService(), {
    migrate: async () => ({ conflicts: 0 }),
  } as any);
  const target = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: randomUUID() } };
  const hold = deferred();
  const started = deferred();
  let allowed = true;
  const maintenance = gateway.withStoreExclusive(target, async () => {
    started.resolve();
    await hold.promise;
    allowed = false;
  });
  await started.promise;
  const waiting = gateway.callTool({
    ...target,
    access: ['write'],
    name: 'memory_write_page',
    args: { path: 'facts/fact.md', body: 'Fact', expectedRevision: 0 },
    beforeCall: async () => {
      if (!allowed) throw new Error('Evidence was deleted');
    },
  });
  const rejected = waiting.catch((error) => error as Error);
  expect(write).not.toHaveBeenCalled();
  hold.resolve();
  await maintenance;
  expect(((await rejected) as Error).message).toBe('Evidence was deleted');
  expect(write).not.toHaveBeenCalled();
  expect(callTool).not.toHaveBeenCalled();
  await gateway.callTool({ ...target, access: ['read'], name: 'memory_status' });
  expect(callTool).toHaveBeenCalledTimes(1);
});
