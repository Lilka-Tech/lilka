import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { memoryRecordAbsent } from '@/server/lilka/memories/domain/services/memory-record-absence';
import { memoryResultObject } from '@/server/lilka/memories/domain/services/memory-result';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

describe('native compatibility gateway', () => {
  let db: DataSource;
  let store: NativeMemoryStoreService;
  let gateway: ScopedMemoryMcpGateway;
  let conflicts = 0;
  const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: randomUUID() } };
  beforeEach(async () => {
    db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    store = new NativeMemoryStoreService(db);
    conflicts = 0;
    gateway = new ScopedMemoryMcpGateway(
      store,
      {
        status: async () => ({ root: '/tmp/memory', enabled: true, pending: 0, errors: [], conflicts: [] }),
        reconcile: async () => ({ root: '/tmp/memory', enabled: true, pending: 0, errors: [], conflicts: [] }),
      } as any,
      new MemoryMcpToolPolicyService(),
      { migrate: async () => ({ conflicts }) } as any,
    );
  });
  afterEach(async () => {
    await db.destroy();
  });
  it('writes and rereads native SQLite with provenance, isolation and revision conflicts', async () => {
    await gateway.callTool({
      ...input,
      name: 'memory_write_page',
      access: ['write'],
      args: { path: 'memory.md', body: 'Use SQLite', expectedRevision: 0 },
      provenance: { sourceIds: ['source'], taskId: 'task' },
    });
    const result = memoryResultObject(await gateway.callTool({ ...input, name: 'memory_read_page', access: ['read'], args: { path: 'memory.md' } }));
    expect(result.body).toBe('Use SQLite');
    expect(result.sourceIds).toEqual(['source']);
    expect(await store.read({ ...input, scope: { ...input.scope, id: randomUUID() } }, 'memory.md')).toBeNull();
    await expect(
      gateway.callTool({ ...input, name: 'memory_write_page', access: ['write'], args: { path: 'memory.md', body: 'Changed', expectedRevision: 0 } }),
    ).rejects.toThrow('revision');
  });
  it('requires explicit deletion capability and confirms native absence without external processes', async () => {
    await gateway.callTool({ ...input, name: 'memory_write_page', access: ['write'], args: { path: 'memory.md', body: 'Remember', expectedRevision: 0 } });
    await expect(gateway.callTool({ ...input, name: 'memory_delete_page', access: ['write'], args: { path: 'memory.md' } })).rejects.toThrow('forget');
    await gateway.callTool({ ...input, name: 'memory_delete_page', access: ['forget'], args: { path: 'memory.md', expectedRevision: 1 } });
    const absent = await gateway.callTool({ ...input, name: 'memory_read_page', access: ['read'], args: { path: 'memory.md' } });
    expect(memoryRecordAbsent(input.backend, input.scope.id, { path: 'memory.md' }, absent)).toBe(true);
    expect(memoryRecordAbsent(input.backend, randomUUID(), { path: 'memory.md' }, absent)).toBe(false);
  });
  it('validates required args and refuses unresolved legacy migration before writes', async () => {
    await expect(gateway.validateRead({ ...input, name: 'memory_read_page', args: {} })).rejects.toThrow('arguments');
    conflicts = 1;
    await expect(
      gateway.callTool({ ...input, name: 'memory_write_page', access: ['write'], args: { path: 'memory.md', body: 'new', expectedRevision: 0 } }),
    ).rejects.toThrow('conflict');
    expect((await store.list(input)).total).toBe(0);
  });
});
