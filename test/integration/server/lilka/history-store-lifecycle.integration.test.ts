import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryStoreLifecycleService } from '@/server/lilka/memories/domain/services/memory-store-lifecycle.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

it('native schema initialization is idempotent and failed revisions never publish memory', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  try {
    const store = new NativeMemoryStoreService(db);
    await store.initialize();
    await store.initialize();
    expect((await db.query('SELECT * FROM native_memory_schema')).length).toBe(1);
    const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: 'user' } };
    await expect(store.write(input, { path: 'memory.md', body: 'Fact', expectedRevision: 3 })).rejects.toThrow('revision');
    expect((await store.list(input)).total).toBe(0);
  } finally {
    await db.destroy();
  }
});

it('never treats legacy or previously written missing stores as new', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  try {
    let service = new MemoryStoreLifecycleService(db);
    await service.runPostListenBootstrap();
    const binding = { backend: MemoryBackendKind.INVESTIGATIVE, scope: { type: MemoryStoreScopeType.USER, id: 'user-a' }, dataDir: '/private/store-a' };
    expect(await service.observe(binding, { rootExists: false, databaseExists: false })).toBe('new');
    expect(await service.read(binding)).toBe('new');
    expect(await service.observe(binding, { rootExists: true, databaseExists: false })).toBe('new');
    await service.startWrite(binding);
    service = new MemoryStoreLifecycleService(db);
    await service.runPostListenBootstrap();
    expect(await service.observe(binding, { rootExists: false, databaseExists: false })).toBe('write-started');
    await service.confirmReady(binding);
    expect(await service.observe(binding, { rootExists: true, databaseExists: true })).toBe('ready');
    expect(await service.observe(binding, { rootExists: true, databaseExists: false })).toBe('missing');
    await expect(service.startWrite(binding)).rejects.toThrow('reconciliation');
    await expect(service.confirmReady(binding)).rejects.toThrow('reconciliation');
    expect(await service.observe(binding, { rootExists: true, databaseExists: true })).toBe('missing');
    const legacy = { ...binding, dataDir: '/private/legacy' };
    expect(await service.observe(legacy, { rootExists: true, databaseExists: false })).toBe('unverified');
    const foreign = { ...binding, scope: { ...binding.scope, id: 'user-b' } };
    expect(await service.observe(foreign, { rootExists: false, databaseExists: false })).toBe('new');
    await expect(service.observe(binding, { rootExists: false, databaseExists: true })).rejects.toThrow('Invalid');
  } finally {
    await db.destroy();
  }
});
