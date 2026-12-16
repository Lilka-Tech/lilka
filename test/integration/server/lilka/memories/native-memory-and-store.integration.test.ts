import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { HarnessCloudBundleService } from '@/server/lilka/harness/application/services/harness-cloud-bundle.service';
import type { HarnessLocationResolver } from '@/server/lilka/harness/application/services/harness-location-resolver.service';
import type { PortableHistoryBundleService } from '@/server/lilka/harness/history/portable-history-bundle.service';
import { MemoryBackendKind, MemoryStoreScopeType, type ResolveMemoryStoreInput } from '@/server/lilka/memories/domain/memory-runtime.types';
import { verifyMemoryProcessExit } from '@/server/lilka/memories/domain/services/memory-process-exit';
import { MemoryStorePathService } from '@/server/lilka/memories/domain/services/memory-store-path.service';
import { forgetMemPalaceWalEntries } from '@/server/lilka/memories/domain/services/mempalace-wal-forgetting';
import { NativeMemoryMigrationService } from '@/server/lilka/memories/domain/services/native-memory-migration.service';
import { NativeMemoryProjectionService } from '@/server/lilka/memories/domain/services/native-memory-projection.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { NativeMemorySyncWorker } from '@/server/lilka/memories/domain/services/native-memory-sync-worker.service';
import { nativeMemoryFixture } from '../../../../shared/native-memory-fixture';

describe('Native SQLite memory, portable projection, migration, and packaging', () => {
  let previousDataRoot: string | undefined;
  let previousAgentsHome: string | undefined;
  let previousMemoryUserRoot: string | undefined;
  let previousMemoryProjectRoot: string | undefined;
  let directory: string;
  let db: DataSource;
  let store: NativeMemoryStoreService;
  let projection: NativeMemoryProjectionService;
  let input: ResolveMemoryStoreInput;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'native-memory-'));
    previousDataRoot = process.env.LILKA_DATA_DIR;
    previousAgentsHome = process.env.LILKA_AGENTS_HOME;
    previousMemoryUserRoot = process.env.LILKA_MEMORY_USER_ROOT;
    previousMemoryProjectRoot = process.env.LILKA_MEMORY_PROJECT_ROOT;
    process.env.LILKA_DATA_DIR = join(directory, 'personal');
    process.env.LILKA_AGENTS_HOME = join(directory, 'user-agents');
    delete process.env.LILKA_MEMORY_USER_ROOT;
    delete process.env.LILKA_MEMORY_PROJECT_ROOT;
    db = await new DataSource({ type: 'sqlite', database: join(directory, 'memory.sqlite'), entities: [], synchronize: false }).initialize();
    store = new NativeMemoryStoreService(db);
    projection = new NativeMemoryProjectionService(store);
    input = {
      backend: MemoryBackendKind.OPERATIONAL,
      scope: { type: MemoryStoreScopeType.PROJECT, id: '11111111-1111-4111-8111-111111111111' },
      project: { id: '11111111-1111-4111-8111-111111111111', localFolderPath: directory, harnessSharingEnabled: true },
    };
  });

  afterEach(async () => {
    if (previousDataRoot === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = previousDataRoot;
    if (previousAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
    else process.env.LILKA_AGENTS_HOME = previousAgentsHome;
    if (previousMemoryUserRoot === undefined) delete process.env.LILKA_MEMORY_USER_ROOT;
    else process.env.LILKA_MEMORY_USER_ROOT = previousMemoryUserRoot;
    if (previousMemoryProjectRoot === undefined) delete process.env.LILKA_MEMORY_PROJECT_ROOT;
    else process.env.LILKA_MEMORY_PROJECT_ROOT = previousMemoryProjectRoot;
    await db.destroy();
    await rm(directory, { recursive: true, force: true });
  });

  it('persists atomically with outbox, isolates scopes, detects stale updates and idempotent retries', async () => {
    const record = await store.write(input, { path: 'memory.md', body: 'main', expectedRevision: 0, requestKey: 'request-1' });
    expect((await store.write(input, { path: 'memory.md', body: 'main', expectedRevision: 0, requestKey: 'request-1' })).revision).toBe(record.revision);
    expect((await db.query('SELECT * FROM native_memory_outbox')).length).toBe(1);
    await expect(store.write(input, { path: 'memory.md', body: 'changed', expectedRevision: 0 })).rejects.toThrow('revision');
    const user: ResolveMemoryStoreInput = {
      backend: MemoryBackendKind.OPERATIONAL,
      scope: { type: MemoryStoreScopeType.USER, id: '22222222-2222-4222-8222-222222222222' },
    };
    expect(await store.read(user, 'memory.md')).toBeNull();
    await store.write(user, { path: 'memory.md', body: 'private' });
    expect((await store.read(input, 'memory.md'))?.body).toBe('main');
  });

  it('keeps content-free dedupe markers so delayed writes cannot resurrect deleted or forgotten content', async () => {
    const original = { path: 'memory.md', body: 'private body', expectedRevision: 0, requestKey: 'original-write' };
    await store.write(input, original);
    await projection.reconcile(input);
    await store.remove(input, { path: 'memory.md' });
    const replayAfterDelete = await store.write(input, original);
    expect(replayAfterDelete.deleted).toBe(true);
    expect(replayAfterDelete.body).toBe('');
    expect(await store.read(input, 'memory.md')).toBeNull();
    await projection.forget(input, { path: 'memory.md', expectedBody: 'private body' });
    const replayAfterForget = await store.write(input, original);
    expect(replayAfterForget.deleted).toBe(true);
    expect(replayAfterForget.body).toBe('');
    expect(await store.read(input, 'memory.md')).toBeNull();
    expect(JSON.stringify(await db.query('SELECT * FROM native_memory_requests'))).not.toContain('private body');
  });

  it('redacts the original request-key payload when moved content is subsequently forgotten', async () => {
    await store.write(input, {
      path: 'facts/a.md',
      body: 'secret-content',
      title: 'secret-title',
      sourceIds: ['secret-source'],
      taskId: 'secret-task',
      requestKey: 'original-create',
    });
    await projection.reconcile(input);
    await store.move(input, { path: 'facts/a.md', toPath: 'facts/b.md' });
    await projection.reconcile(input);
    await store.remove(input, { path: 'facts/b.md' });
    await projection.forget(input, { path: 'facts/b.md', expectedBody: 'secret-content' });
    const requests = JSON.stringify(await db.query('SELECT * FROM native_memory_requests'));
    for (const secret of ['secret-content', 'secret-title', 'secret-source', 'secret-task']) expect(requests).not.toContain(secret);
  });

  it('rejects a physical purge when an empty principal is recreated during the filesystem write', async () => {
    const first = await store.write(input, { path: 'memory.md', body: 'old' });
    await projection.reconcile(input);
    await store.remove(input, { path: 'memory.md' });
    const fs = (projection as unknown as { fs: { writeTextAtomic: (...args: unknown[]) => Promise<void> } }).fs;
    const write = fs.writeTextAtomic.bind(fs);
    let newRevision = 0;
    fs.writeTextAtomic = async (...args) => {
      await write(...args);
      const recreated = await store.write(input, { path: 'memory.md', body: '', expectedRevision: 0 });
      newRevision = recreated.revision;
    };
    await expect(projection.forget(input, { path: 'memory.md', expectedBody: 'old' })).rejects.toThrow('revision changed');
    const current = await store.read(input, 'memory.md');
    expect(current?.revision).toBe(newRevision);
    expect(current?.id).not.toBe(first.id);
  });

  it('roundtrips near-limit bodies with bounded metadata and rejects oversized titles', async () => {
    const body = 'x'.repeat(1024 * 1024);
    await store.write(input, { path: 'memory.md', body, title: 'T'.repeat(300) });
    expect((await projection.reconcile(input)).errors).toHaveLength(0);
    expect((await projection.reconcile(input)).errors).toHaveLength(0);
    const cloneDb = await new DataSource({ type: 'sqlite', database: join(directory, 'large-clone.sqlite'), entities: [] }).initialize();
    try {
      const cloneStore = new NativeMemoryStoreService(cloneDb);
      const clone = new NativeMemoryProjectionService(cloneStore);
      expect((await clone.reconcile(input)).errors).toHaveLength(0);
      expect((await cloneStore.read(input, 'memory.md'))?.body).toBe(body);
    } finally {
      await cloneDb.destroy();
    }
    await expect(store.write(input, { path: 'facts/title.md', body: 'content', title: 'T'.repeat(301) })).rejects.toThrow('title');
  });

  it('rolls back records when the transactional outbox fails and rejects one concurrent writer', async () => {
    await store.initialize();
    await db.query("CREATE TRIGGER reject_memory_outbox BEFORE INSERT ON native_memory_outbox BEGIN SELECT RAISE(ABORT,'outbox failed'); END");
    await expect(store.write(input, { path: 'memory.md', body: 'must roll back' })).rejects.toThrow('outbox failed');
    expect(await store.read(input, 'memory.md')).toBeNull();
    await db.query('DROP TRIGGER reject_memory_outbox');
    const first = await store.write(input, { path: 'memory.md', body: 'initial' });
    const results = await Promise.allSettled([
      store.write(input, { path: 'memory.md', body: 'a', expectedRevision: first.revision }),
      store.write(input, { path: 'memory.md', body: 'b', expectedRevision: first.revision }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect((await store.read(input, 'memory.md'))?.revision).toBe(2);
  });

  it('roundtrips external edits and preserves divergent conflicts until explicit resolution', async () => {
    await store.write(input, { path: 'memory.md', body: 'original' });
    const first = await projection.reconcile(input);
    expect(first.pending).toBe(0);
    const path = join(first.root!, 'memory.md');
    const original = await readFile(path, 'utf8');
    await writeFile(path, original.replace('original', 'external'));
    expect((await projection.reconcile(input)).conflicts).toHaveLength(0);
    expect((await store.read(input, 'memory.md'))?.body).toBe('external');
    await store.write(input, { path: 'memory.md', body: 'database' });
    await writeFile(path, (await readFile(path, 'utf8')).replace('external', 'file'));
    expect((await projection.reconcile(input)).conflicts).toHaveLength(1);
    expect(await readFile(path, 'utf8')).toContain('file');
    await projection.resolveConflict(input, { path: 'memory.md', resolution: 'database' });
    expect(await readFile(path, 'utf8')).toContain('database');
  });

  it('pauses both directions then reconciles before publishing when enabled', async () => {
    await store.write(input, { path: 'memory.md', body: 'base' });
    const first = await projection.reconcile(input);
    input.project!.harnessSharingEnabled = false;
    await store.write(input, { path: 'memory.md', body: 'local' });
    expect((await projection.reconcile(input)).enabled).toBe(false);
    await writeFile(join(first.root!, 'memory.md'), (await readFile(join(first.root!, 'memory.md'), 'utf8')).replace('base', 'remote'));
    input.project!.harnessSharingEnabled = true;
    expect((await projection.reconcile(input)).conflicts).toHaveLength(1);
  });

  it('preserves tombstones in a clone and keeps move identity', async () => {
    const memory = await store.write(input, { path: 'facts/a.md', body: 'fact' });
    await projection.reconcile(input);
    expect((await store.move(input, { path: 'facts/a.md', toPath: 'facts/b.md' })).id).toBe(memory.id);
    await projection.reconcile(input);
    await store.remove(input, { path: 'facts/b.md' });
    const state = await projection.reconcile(input);
    const otherDb = await new DataSource({ type: 'sqlite', database: join(directory, 'clone.sqlite'), entities: [] }).initialize();
    try {
      const other = new NativeMemoryStoreService(otherDb);
      const clone = new NativeMemoryProjectionService(other);
      await clone.reconcile(input);
      expect((await other.list(input)).total).toBe(0);
      expect((await other.all(input)).length).toBe(2);
      expect(state.pending).toBe(0);
    } finally {
      await otherDb.destroy();
    }
  });

  it('propagates rename to an existing receiver before importing the moved identity', async () => {
    const memory = await store.write(input, { path: 'facts/z.md', body: 'same identity' });
    await projection.reconcile(input);
    const receiverDb = await new DataSource({ type: 'sqlite', database: join(directory, 'receiver.sqlite'), entities: [] }).initialize();
    try {
      const receiverStore = new NativeMemoryStoreService(receiverDb);
      const receiver = new NativeMemoryProjectionService(receiverStore);
      await receiver.reconcile(input);
      await store.move(input, { path: 'facts/z.md', toPath: 'facts/a.md' });
      await projection.reconcile(input);
      const result = await receiver.reconcile(input);
      expect(result.conflicts).toHaveLength(0);
      expect(result.errors).toEqual([]);
      expect(await receiverStore.read(input, 'facts/z.md')).toBeNull();
      expect((await receiverStore.read(input, 'facts/a.md'))?.id).toBe(memory.id);
      await store.move(input, { path: 'facts/a.md', toPath: 'facts/z.md' });
      await projection.reconcile(input);
      const returned = await receiver.reconcile(input);
      expect(returned.conflicts).toHaveLength(0);
      expect(returned.errors).toHaveLength(0);
      expect((await receiverStore.read(input, 'facts/z.md'))?.id).toBe(memory.id);
      expect(await receiverStore.read(input, 'facts/a.md')).toBeNull();
    } finally {
      await receiverDb.destroy();
    }
  });

  it('imports move tombstones without transient active duplicates when the receiver missed intermediate moves', async () => {
    const first = await store.write(input, { path: 'facts/a.md', body: 'preserved' });
    await projection.reconcile(input);
    const receiverDb = await new DataSource({ type: 'sqlite', database: join(directory, 'late-receiver.sqlite'), entities: [] }).initialize();
    try {
      const receiverStore = new NativeMemoryStoreService(receiverDb);
      const receiver = new NativeMemoryProjectionService(receiverStore);
      await receiver.reconcile(input);
      await store.move(input, { path: 'facts/a.md', toPath: 'facts/b.md' });
      await projection.reconcile(input);
      await store.move(input, { path: 'facts/b.md', toPath: 'facts/a.md' });
      await projection.reconcile(input);
      const state = await receiver.reconcile(input);
      expect(state.errors).toHaveLength(0);
      expect(state.conflicts).toHaveLength(0);
      expect((await receiverStore.read(input, 'facts/a.md'))?.id).toBe(first.id);
      expect(await receiverStore.read(input, 'facts/b.md')).toBeNull();
    } finally {
      await receiverDb.destroy();
    }
  });

  it('recreates principal with a fresh generation and rejects stale files from before deletion', async () => {
    const original = await store.write(input, { path: 'memory.md', body: 'old' });
    const state = await projection.reconcile(input);
    const stale = await readFile(join(state.root!, 'memory.md'), 'utf8');
    await store.remove(input, { path: 'memory.md' });
    await projection.reconcile(input);
    const recreated = await store.write(input, { path: 'memory.md', body: 'new', expectedRevision: 0 });
    expect(recreated.id).not.toBe(original.id);
    await projection.reconcile(input);
    await writeFile(join(state.root!, 'memory.md'), stale);
    const result = await projection.reconcile(input);
    expect(result.errors.length + result.conflicts.length).toBeGreaterThan(0);
    expect((await store.read(input, 'memory.md'))?.body).toBe('new');
  });

  it('restores a deleted file conflict as a fresh generation immune to old tombstones', async () => {
    const original = await store.write(input, { path: 'memory.md', body: 'restored content' });
    const state = await projection.reconcile(input);
    const originalFile = await readFile(join(state.root!, 'memory.md'), 'utf8');
    await store.remove(input, { path: 'memory.md' });
    await projection.reconcile(input);
    const oldTombstone = await readFile(join(state.root!, 'memory.md'), 'utf8');
    await writeFile(join(state.root!, 'memory.md'), originalFile);
    expect((await projection.reconcile(input)).conflicts).toHaveLength(1);
    await projection.resolveConflict(input, { path: 'memory.md', resolution: 'file' });
    const restored = await store.read(input, 'memory.md');
    expect(restored?.id).not.toBe(original.id);
    await writeFile(join(state.root!, 'memory.md'), oldTombstone);
    const stale = await projection.reconcile(input);
    expect(stale.errors.length + stale.conflicts.length).toBeGreaterThan(0);
    expect((await store.read(input, 'memory.md'))?.id).toBe(restored?.id);
    expect((await store.read(input, 'memory.md'))?.body).toBe('restored content');
  });

  it('restarts after projection failure without losing SQLite writes', async () => {
    await store.write(input, { path: 'memory.md', body: 'durable' });
    await mkdir(join(directory, '.agents', 'memories'), { recursive: true });
    await mkdir(join(directory, '.agents', 'memories', 'memory.md'));
    expect((await projection.reconcile(input)).errors.length).toBeGreaterThan(0);
    expect((await store.read(input, 'memory.md'))?.body).toBe('durable');
    await rm(join(directory, '.agents', 'memories', 'memory.md'), { recursive: true });
    const restarted = new NativeMemoryProjectionService(new NativeMemoryStoreService(db));
    expect((await restarted.reconcile(input)).pending).toBe(0);
  });

  it('resolves dedicated roots and preserves account-specific paths and toggles', async () => {
    const dedicated = await mkdtemp(join(tmpdir(), 'native-harness-'));
    try {
      input.project!.harnessRepositoryPath = dedicated;
      await store.write(input, { path: 'memory.md', body: 'dedicated' });
      expect((await projection.reconcile(input)).root).toBe(join(await realpath(dedicated), 'memories'));
      const user: ResolveMemoryStoreInput = {
        backend: MemoryBackendKind.OPERATIONAL,
        scope: { type: MemoryStoreScopeType.USER, id: '22222222-2222-4222-8222-222222222222' },
      };
      expect(await store.readInjection(user)).toBe(true);
      await store.setInjection(user, false);
      expect(await store.readInjection(user)).toBe(false);
      const other = { ...user, scope: { ...user.scope, id: '33333333-3333-4333-8333-333333333333' } };
      expect(await store.readInjection(other)).toBe(true);
      await store.write(user, { path: 'memory.md', body: 'private' });
      expect((await projection.reconcile(user)).root).toBe(join(process.env.LILKA_AGENTS_HOME!, 'memories'));
    } finally {
      await rm(dedicated, { recursive: true, force: true });
    }
  });

  it('forgets body from SQLite and disk but refuses to overwrite divergent external content', async () => {
    await store.write(input, { path: 'memory.md', body: 'sensitive', requestKey: 'secret-request' });
    const state = await projection.reconcile(input);
    await projection.forget(input, { path: 'memory.md', expectedBody: 'sensitive' });
    expect(await store.read(input, 'memory.md')).toBeNull();
    expect(await readFile(join(state.root!, 'memory.md'), 'utf8')).not.toContain('sensitive');
    expect(JSON.stringify(await db.query('SELECT * FROM native_memory_requests'))).not.toContain('sensitive');
    const current = await store.write(input, { path: 'memory.md', body: 'new' });
    await projection.reconcile(input);
    await writeFile(join(state.root!, 'memory.md'), (await readFile(join(state.root!, 'memory.md'), 'utf8')).replace('new', 'external'));
    await expect(projection.forget(input, { path: 'memory.md', expectedBody: 'new', expectedRevision: current.revision })).rejects.toThrow('changed');
    expect((await store.read(input, 'memory.md'))?.body).toBe('new');
  });

  it('keeps SQLite available when a dedicated root is invalid or symlinked and reports projection errors', async () => {
    const migration = new NativeMemoryMigrationService(store, projection);
    input.project!.localFolderPath = null;
    const first = await store.write(input, { path: 'memory.md', body: 'stored without root' });
    const invalid = await migration.migrate(input);
    expect(invalid.projection.enabled).toBe(true);
    expect(invalid.projection.root).toBeNull();
    expect(invalid.projection.errors.length).toBeGreaterThan(0);
    expect((await store.list(input)).total).toBe(1);
    await store.write(input, { path: 'memory.md', body: 'updated without root', expectedRevision: first.revision });
    input.project!.localFolderPath = directory;
    const target = await mkdtemp(join(tmpdir(), 'native-invalid-target-'));
    const link = join(directory, 'dedicated-link');
    await symlink(target, link);
    input.project!.harnessRepositoryPath = link;
    try {
      const status = await projection.reconcile(input);
      expect(status.root).toBeNull();
      expect(status.errors.length).toBeGreaterThan(0);
      expect((await store.read(input, 'memory.md'))?.body).toBe('updated without root');
      expect((await readdir(target)).length).toBe(0);
    } finally {
      await rm(target, { recursive: true, force: true });
    }
  });

  it('scrubs sensitive titles and provenance from deletion and move tombstones', async () => {
    await store.write(input, { path: 'facts/a.md', body: 'body', title: 'sensitive title', sourceIds: ['private-source'], taskId: 'private-task' });
    await projection.reconcile(input);
    const removed = await store.remove(input, { path: 'facts/a.md' });
    expect(removed.title).toBe('');
    expect(removed.sourceIds).toHaveLength(0);
    expect(removed.taskId).toBeNull();
    const status = await projection.reconcile(input);
    expect(await readFile(join(status.root!, 'facts/a.md'), 'utf8')).not.toContain('sensitive title');
    await store.write(input, { path: 'facts/a.md', body: 'body', title: 'another title' });
    await store.move(input, { path: 'facts/a.md', toPath: 'facts/b.md' });
    const tombstone = (await store.all(input)).find((record) => record.path === 'facts/a.md');
    expect(tombstone?.title).toBe('');
  });

  it('does not treat missing root as deletion and rejects unsafe document paths', async () => {
    await store.write(input, { path: 'memory.md', body: 'retained' });
    const first = await projection.reconcile(input);
    await rm(first.root!, { recursive: true });
    await projection.reconcile(input);
    expect((await store.read(input, 'memory.md'))?.body).toBe('retained');
    await expect(store.write(input, { path: '../escape.md', body: 'bad' })).rejects.toThrow();
  });

  it('backs up exact legacy bytes, imports resumably and leaves disagreements for explicit resolution', async () => {
    const legacy = join(process.env.LILKA_DATA_DIR!, 'memory', 'projects', input.scope.id, 'ai-memory', 'wiki');
    await mkdir(legacy, { recursive: true });
    await writeFile(join(legacy, 'notes.md'), 'legacy content');
    const migration = new NativeMemoryMigrationService(store, projection);
    expect((await migration.preview(input)).files[0].status).toBe('pending');
    const result = await migration.migrate(input);
    expect(result.imported).toBe(1);
    expect((await store.read(input, 'legacy/notes.md'))?.body).toBe('legacy content');
    expect((await migration.migrate(input)).imported).toBe(0);
    expect(await readFile(join(legacy, 'notes.md'), 'utf8')).toBe('legacy content');
    await writeFile(join(legacy, 'notes.md'), 'changed legacy content');
    expect((await migration.preview(input)).conflicts).toBe(1);
    expect((await migration.migrate(input)).conflicts).toBe(0);
    expect((await store.read(input, 'legacy/notes.md'))?.body).toBe('legacy content');
    const variant = (await migration.preview(input)).files[0];
    await migration.resolve(input, {
      path: variant.path,
      source: variant.source,
      digest: variant.digest,
      expectedRevision: (await store.read(input, variant.path))!.revision,
    });
    expect((await migration.preview(input)).conflicts).toBe(0);
    expect((await store.read(input, variant.path))?.body).toBe('changed legacy content');
    await rm(result.backupRoot, { recursive: true, force: true });
  });

  it('keeps legacy inspection explicit after cutover and native access working after legacy changes', async () => {
    const legacy = join(process.env.LILKA_DATA_DIR!, 'memory', 'projects', input.scope.id, 'ai-memory', 'wiki');
    await mkdir(legacy, { recursive: true });
    await writeFile(join(legacy, 'notes.md'), 'first');
    const migration = new NativeMemoryMigrationService(store, projection);
    expect((await migration.migrate(input)).activated).toBe(true);
    await writeFile(join(legacy, 'notes.md'), 'late legacy change');
    const restartedMigration = new NativeMemoryMigrationService(new NativeMemoryStoreService(db), new NativeMemoryProjectionService(store));
    const regular = await restartedMigration.migrate(input);
    expect(regular.conflicts).toBe(0);
    expect(regular.activated).toBe(true);
    const record = await store.read(input, 'legacy/notes.md');
    await store.write(input, { path: record!.path, body: 'native update', expectedRevision: record!.revision });
    expect((await restartedMigration.migrate(input)).conflicts).toBe(0);
    const preview = await restartedMigration.preview(input);
    expect(preview.conflicts).toBe(1);
    expect(preview.activated).toBe(true);
    expect(await readFile(join(legacy, 'notes.md'), 'utf8')).toBe('late legacy change');
  });

  it('imports a fresh shared Harness without preexisting SQLite records', async () => {
    const root = join(directory, '.agents', 'memories');
    await mkdir(root, { recursive: true });
    await writeFile(join(root, 'memory.md'), 'shared principal');
    const original = db.getRepository.bind(db);
    db.getRepository = (() => ({ findBy: async () => [input.project], findOneBy: async () => input.project })) as typeof db.getRepository;
    try {
      const worker = new NativeMemorySyncWorker(store, projection, new NativeMemoryMigrationService(store, projection));
      await worker.tick();
      await worker.onModuleDestroy();
      expect((await store.read(input, 'memory.md'))?.body).toBe('shared principal');
    } finally {
      db.getRepository = original;
    }
  });

  it('exports the latest native memory and blocks unresolved file conflicts', async () => {
    const migration = new NativeMemoryMigrationService(store, projection);
    const location = {
      resolve: async () => ({ project: input.project, harnessRoot: join(directory, '.agents') }),
      resolvePortable: async () => ({ root: join(directory, '.agents'), migrationState: 'migrated', project: input.project }),
    };
    const bundles = new HarnessCloudBundleService(location as unknown as HarnessLocationResolver, {} as PortableHistoryBundleService, migration);
    await store.write(input, { path: 'memory.md', body: 'before' });
    await projection.reconcile(input);
    await store.write(input, { path: 'memory.md', body: 'latest' });
    const bytes = await bundles.packProjectHarness(input.scope.id);
    expect(bytes.length).toBeGreaterThan(0);
    const root = (await projection.status(input)).root!;
    expect(await readFile(join(root, 'memory.md'), 'utf8')).toContain('latest');
    await store.write(input, { path: 'memory.md', body: 'database conflict' });
    await writeFile(join(root, 'memory.md'), (await readFile(join(root, 'memory.md'), 'utf8')).replace('latest', 'external conflict'));
    await expect(bundles.packProjectHarness(input.scope.id)).rejects.toThrow('conflicts resolved');
  });
});

describe('Memory store path DI, gateway maintenance, process exit, and MemPalace WAL forgetting', () => {
  it('uses the configured root through Nest dependency injection and boots without an explicit root provider', async () => {
    const injectedModule = await Test.createTestingModule({
      providers: [MemoryStorePathService, { provide: 'LILKA_MEMORY_USER_ROOT', useValue: '/tmp/qa-memory-injected' }],
    }).compile();
    try {
      expect(
        injectedModule
          .get(MemoryStorePathService)
          .resolveDataDir({ backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: 'qa-user' } }),
      ).toBe('/tmp/qa-memory-injected/qa-user/ai-memory');
    } finally {
      await injectedModule.close();
    }

    const defaultModule = await Test.createTestingModule({ providers: [MemoryStorePathService] }).compile();
    try {
      expect(defaultModule.get(MemoryStorePathService)).toBeInstanceOf(MemoryStorePathService);
    } finally {
      await defaultModule.close();
    }
  });

  it('keeps legacy physical erasure unknown and rechecks authorization before native access', async () => {
    const root = await mkdtemp(join(tmpdir(), 'native-gateway-maintenance-'));
    const { db, gateway, store } = await nativeMemoryFixture(join(root, 'fixture.sqlite'));
    const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: 'maintenance' } };
    try {
      await store.write(input, { path: 'memory.md', body: 'CURRENT', expectedRevision: 0 });
      const authorize = async () => {};
      expect(await gateway.inspectOperationalCheckpoint(input, { path: 'memory.md', body: 'OLD' }, authorize)).toEqual({
        state: 'unknown',
        commits: 0,
        objects: 0,
      });
      await expect(gateway.forgetOperationalHistoricalSql(input, { path: 'memory.md', expectedBody: 'OLD' }, authorize, async () => {})).rejects.toThrow(
        'Legacy SQL',
      );
      await expect(
        gateway.callTool({
          ...input,
          access: ['forget'],
          name: 'memory_delete_page',
          args: { path: 'memory.md', expectedRevision: 1 },
          beforeCall: async () => {
            throw new Error('revoked');
          },
        }),
      ).rejects.toThrow('revoked');
      expect((await store.read(input, 'memory.md'))?.body).toBe('CURRENT');
      await expect(gateway.callTool({ ...input, access: ['forget'], name: 'memory_delete_page', args: { path: 'memory.md' } })).rejects.toThrow('arguments');
    } finally {
      await db.destroy();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('does not mistake a live process for verified termination and verifies exited child processes', async () => {
    await expect(verifyMemoryProcessExit(process.pid, 10)).rejects.toThrow('still running');
    await expect(verifyMemoryProcessExit(0)).rejects.toThrow('identity unavailable');
    expect(process.kill(process.pid, 0)).toBe(true);

    const child = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' });
    const pid = child.pid!;
    await new Promise<void>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', () => resolve());
    });
    await verifyMemoryProcessExit(pid);
    expect(pid).toBeGreaterThan(0);
  });

  it('selectively removes drawer audit history while refusing malformed or unsupported MemPalace WAL entries', () => {
    const selected = 'drawer_wing_room_123';
    const other = '{ "operation": "add_drawer", "params": { "drawer_id": "drawer_other", "content_preview": "Other private evidence" } }';
    const records = ['add_drawer', 'update_drawer', 'delete_drawer'].map((operation) =>
      JSON.stringify({ operation, params: { drawer_id: selected, deleted_meta: { source_file: 'private-origin' }, content_preview: '[REDACTED 20 chars]' } }),
    );
    const result = forgetMemPalaceWalEntries([...records, other, ''].join('\n'), [selected]);
    expect(result.removed).toBe(3);
    expect(result.body).toBe(`${other}\n`);
    expect(result.body).not.toContain('private-origin');
    expect(forgetMemPalaceWalEntries(result.body, [selected])).toEqual({ body: result.body, removed: 0 });

    expect(() => forgetMemPalaceWalEntries('{broken', [selected])).toThrow('repair');
    expect(() => forgetMemPalaceWalEntries(JSON.stringify({ operation: 'future_delete', params: { drawer_id: selected } }), [selected])).toThrow('Unsupported');
    expect(() => forgetMemPalaceWalEntries(JSON.stringify({ operation: 'merge', params: { source_drawer: selected } }), [selected])).toThrow('Unresolved');
    const escapedReference = JSON.stringify({ operation: 'merge', params: { source_drawer: selected } }).replace(selected, '\\u0064rawer_wing_room_123');
    expect(() => forgetMemPalaceWalEntries(escapedReference, [selected])).toThrow('Unresolved');
    expect(() => forgetMemPalaceWalEntries(' '.repeat(8 * 1024 * 1024 + 1), [selected])).toThrow('budget');
    expect(() => forgetMemPalaceWalEntries('', ['../outside'])).toThrow('target');
  });
});
