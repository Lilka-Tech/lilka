import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { MemoryBackendKind } from '@/server/lilka/memories/domain/memory-runtime.types';
import { reconcileOperationalSqlCleanup, reserveOperationalSqlCleanup } from '@/server/lilka/memories/domain/services/operational-sql-cleanup-intent';

it('persists uncertain SQL publication across restart and rejects conflicting retries or ownership', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-sql-intent-'));
  const open = () =>
    new DataSource({ type: 'sqlite', database: join(directory, 'fixture.sqlite'), entities: [HistoryDeletionEntity], synchronize: true }).initialize();
  let db = await open();
  try {
    const principalId = crypto.randomUUID();
    const writeId = crypto.randomUUID();
    const deletion = await db.getRepository(HistoryDeletionEntity).save({
      principalId,
      requestKey: 'fixture',
      sourceIds: [],
      chronicleIds: [],
      batchIds: [],
      state: 'provider-pending',
      providerOperations: [
        {
          writeId,
          backend: MemoryBackendKind.OPERATIONAL,
          scopeType: 'user',
          scopeId: principalId,
          removedSourceIds: [],
          retainedSourceIds: [],
          action: 'reassess',
          state: 'reassessed',
          residuals: 'present',
        },
      ],
    });
    const target = { deletionId: deletion.id, principalId, writeId, scopeType: 'user' as const, scopeId: principalId };
    const intent = { beforeHash: 'a'.repeat(64), afterHash: 'b'.repeat(64), removedPageIds: ['c'.repeat(32)] };
    await Promise.all([reserveOperationalSqlCleanup(db, target, intent), reserveOperationalSqlCleanup(db, target, intent)]);
    const saved = (await db.getRepository(HistoryDeletionEntity).findOneByOrFail({ id: deletion.id })).providerOperations[0].sqlCleanup!;
    expect(saved.state).toBe('unknown');
    await db.destroy();
    db = await open();
    await reserveOperationalSqlCleanup(db, target, intent);
    expect((await db.getRepository(HistoryDeletionEntity).findOneByOrFail({ id: deletion.id })).providerOperations[0].sqlCleanup).toEqual(saved);
    expect(await reconcileOperationalSqlCleanup(db, target, intent.beforeHash)).toBe('retry');
    expect(await reconcileOperationalSqlCleanup(db, target, 'e'.repeat(64))).toBe('conflict');
    expect((await db.getRepository(HistoryDeletionEntity).findOneByOrFail({ id: deletion.id })).providerOperations[0].sqlCleanup).toEqual(saved);
    await expect(reconcileOperationalSqlCleanup(db, { ...target, scopeId: crypto.randomUUID() }, intent.afterHash)).rejects.toThrow('eligible');
    expect(await reconcileOperationalSqlCleanup(db, target, intent.afterHash)).toBe('processed');
    const processed = (await db.getRepository(HistoryDeletionEntity).findOneByOrFail({ id: deletion.id })).providerOperations[0].sqlCleanup!;
    expect(processed.processedAt).toBeTruthy();
    await db.destroy();
    db = await open();
    expect(await reconcileOperationalSqlCleanup(db, target, intent.afterHash)).toBe('processed');
    expect(await reconcileOperationalSqlCleanup(db, target, intent.beforeHash)).toBe('conflict');
    expect((await db.getRepository(HistoryDeletionEntity).findOneByOrFail({ id: deletion.id })).providerOperations[0].sqlCleanup).toEqual(processed);
    await expect(reserveOperationalSqlCleanup(db, target, { ...intent, afterHash: 'd'.repeat(64) })).rejects.toThrow('reconciliation');
    await expect(reserveOperationalSqlCleanup(db, { ...target, principalId: crypto.randomUUID() }, intent)).rejects.toThrow();
    await expect(reserveOperationalSqlCleanup(db, { ...target, scopeId: crypto.randomUUID() }, intent)).rejects.toThrow('eligible');
    await expect(reserveOperationalSqlCleanup(db, target, { ...intent, removedPageIds: [] })).rejects.toThrow('Invalid');
    expect((await db.getRepository(HistoryDeletionEntity).findOneByOrFail({ id: deletion.id })).providerOperations[0].sqlCleanup).toEqual(processed);
  } finally {
    if (db.isInitialized) await db.destroy();
    await rm(directory, { recursive: true, force: true });
  }
});
