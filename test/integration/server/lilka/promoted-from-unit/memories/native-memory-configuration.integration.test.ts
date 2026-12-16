import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { NativeMemoryMigrationService } from '@/server/lilka/memories/domain/services/native-memory-migration.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';

it('exposes legacy agent optouts as scope decisions without choosing an arbitrary global setting', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  try {
    await db.query('CREATE TABLE agent_entity (id TEXT,name TEXT,injectUserMemory INTEGER,injectProjectMemory INTEGER)');
    await db.query('INSERT INTO agent_entity VALUES (?,?,?,?)', ['a', 'Private optout', 0, 1]);
    const store = new NativeMemoryStoreService(db),
      migration = new NativeMemoryMigrationService(store, {} as any);
    const user = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: 'account' } };
    const project = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.PROJECT, id: 'project' }, project: { id: 'project' } };
    expect(await migration.principalConfiguration(user)).toEqual({ pending: true, disabledAgents: [{ id: 'a', name: 'Private optout' }] });
    expect(await migration.principalConfiguration(project)).toEqual({ pending: false, disabledAgents: [] });
    await store.setInjection(user, true);
    expect(await migration.principalConfiguration(user)).toEqual({ pending: false, disabledAgents: [] });
    expect(await store.readInjection(user)).toBe(true);
    expect((await migration.principalConfiguration({ ...user, scope: { ...user.scope, id: 'other' } })).pending).toBe(true);
  } finally {
    await db.destroy();
  }
});

it('ignores the bundled compressor and unrelated project-specific agent choices', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  try {
    await db.query('CREATE TABLE agent_entity (id TEXT,name TEXT,injectUserMemory INTEGER,injectProjectMemory INTEGER,scopeProjectId TEXT)');
    await db.query('INSERT INTO agent_entity VALUES (?,?,?,?,?)', ['6449f45f-80e5-4e40-858a-31c718cf4d71', 'Context Compressor', 0, 0, null]);
    await db.query('INSERT INTO agent_entity VALUES (?,?,?,?,?)', ['a', 'Foreign project optout', 1, 0, 'foreign']);
    const store = new NativeMemoryStoreService(db),
      migration = new NativeMemoryMigrationService(store, {} as any);
    const user = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: 'account' } };
    const project = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.PROJECT, id: 'project' }, project: { id: 'project' } };
    expect((await migration.principalConfiguration(user)).pending).toBe(false);
    expect((await migration.principalConfiguration(project)).pending).toBe(false);
    await db.query('INSERT INTO agent_entity VALUES (?,?,?,?,?)', ['b', 'Current project optout', 1, 0, 'project']);
    expect((await migration.principalConfiguration(project)).disabledAgents).toEqual([{ id: 'b', name: 'Current project optout' }]);
  } finally {
    await db.destroy();
  }
});
