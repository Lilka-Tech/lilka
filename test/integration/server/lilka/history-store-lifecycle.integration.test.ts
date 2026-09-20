import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryStoreLifecycleService } from '@/server/lilka/memories/domain/services/memory-store-lifecycle.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

it('records mutation intent before provider execution and confirms only complete status', async () => {
  const gateway = Object.create(ScopedMemoryMcpGateway.prototype);
  const events: string[] = [];
  gateway.policy = { require: (_backend: unknown, name: string) => (name === 'mempalace_status' ? 'read' : 'write') };
  gateway.withStoreExclusive = async (_input: unknown, execute: () => Promise<unknown>) => execute();
  gateway.lifecycle = {
    startWrite: async () => {
      events.push('intent');
    },
    confirmReady: async () => {
      events.push('ready');
    },
  };
  let response: any = { success: true };
  gateway.connect = async () => ({
    binding: { dataDir: '/private/store' },
    client: {
      callTool: async () => {
        events.push('provider');
        return { content: [{ type: 'text', text: JSON.stringify(response) }] };
      },
    },
  });
  const input = {
    backend: MemoryBackendKind.INVESTIGATIVE,
    scope: { type: MemoryStoreScopeType.USER, id: 'owner' },
    access: ['write'],
    name: 'mempalace_add_drawer',
  };
  await gateway.callTool(input);
  expect(events).toEqual(['intent', 'provider']);
  events.length = 0;
  response = { total_drawers: 0, partial: true };
  await gateway.callTool({ ...input, name: 'mempalace_status', access: ['read'] });
  expect(events).toEqual(['provider']);
  events.length = 0;
  response = { total_drawers: 0, wings: {}, rooms: {} };
  await gateway.callTool({ ...input, name: 'mempalace_status', access: ['read'] });
  expect(events).toEqual(['provider', 'ready']);
});

it('probes the investigative root before initialization and rejects unsafe or lost databases', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  try {
    const lifecycle = new MemoryStoreLifecycleService(db);
    await lifecycle.runPostListenBootstrap();
    const gateway = Object.create(ScopedMemoryMcpGateway.prototype);
    gateway.lifecycle = lifecycle;
    const binding = { backend: MemoryBackendKind.INVESTIGATIVE, scope: { type: MemoryStoreScopeType.USER, id: 'owner' }, dataDir: '/private/store' };
    let rootExists = false,
      databaseExists = false,
      symbolic = false;
    gateway.safeStat = async (_root: string, relative: string) => {
      if (!(relative === 'store' ? rootExists : databaseExists)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
      return { directory: relative === 'store', file: relative !== 'store', symbolic };
    };
    await gateway.observeInvestigativeStore(binding);
    expect(await lifecycle.observe(binding, { rootExists: false, databaseExists: false })).toBe('new');
    rootExists = true;
    databaseExists = true;
    symbolic = true;
    await expect(gateway.observeInvestigativeStore(binding)).rejects.toThrow('Unsafe');
    symbolic = false;
    await gateway.observeInvestigativeStore(binding);
    await lifecycle.confirmReady(binding);
    databaseExists = false;
    await expect(gateway.observeInvestigativeStore(binding)).rejects.toThrow('reconciliation');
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
