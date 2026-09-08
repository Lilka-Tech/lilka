import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryProviderDeletionService } from '@/server/lilka/memories/domain/services/history-provider-deletion.service';

for (const scenario of ['changed-store', 'missing-audit', 'changed-audit-scope', 'missing-audit-payload'] as const)
  it(`preserves uncertain SQL publication: ${scenario}`, async () => {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [HistoryDeletionEntity, MemoryCurationWriteEntity],
    }).initialize();
    try {
      const principalId = crypto.randomUUID();
      const write = await db.getRepository(MemoryCurationWriteEntity).save({
        taskId: crypto.randomUUID(),
        triggerExecutionId: crypto.randomUUID(),
        backend: MemoryBackendKind.OPERATIONAL,
        scopeType: MemoryStoreScopeType.USER,
        scopeId: principalId,
        operation: 'memory_write_page',
        requestHash: crypto.randomUUID(),
        request: { path: 'fact.md', body: 'Synthetic' },
        sourceIds: [],
        status: 'completed',
      });
      const repo = db.getRepository(HistoryDeletionEntity);
      const intent = {
        version: 1 as const,
        state: 'unknown' as const,
        beforeHash: 'a'.repeat(64),
        afterHash: 'b'.repeat(64),
        removedPageIds: ['c'.repeat(32)],
        reservedAt: new Date().toISOString(),
      };
      const deletion = await repo.save({
        principalId,
        requestKey: crypto.randomUUID(),
        sourceIds: [],
        chronicleIds: [],
        batchIds: [],
        state: 'provider-pending',
        errorCode: 'SQL_CLEANUP_PENDING',
        providerOperations: [
          {
            writeId: write.id,
            backend: write.backend,
            scopeType: write.scopeType,
            scopeId: principalId,
            removedSourceIds: [],
            retainedSourceIds: [],
            action: 'reassess',
            state: 'reassessed',
            residuals: 'present',
            sqlCleanup: intent,
          },
        ],
      });
      const independent = await db
        .getRepository(MemoryCurationWriteEntity)
        .save({ ...write, id: undefined, requestHash: crypto.randomUUID(), request: { path: 'independent.md', body: 'Independent synthetic' } });
      const independentError = scenario === 'changed-store' ? 'PROVIDER_ABSENCE_NOT_PROVEN' : 'SQL_CLEANUP_PENDING';
      deletion.providerOperations.push({ ...deletion.providerOperations[0]!, writeId: independent.id, sqlCleanup: undefined, errorCode: independentError });
      await repo.save(deletion);
      let independentChecked = false;
      let reads = 0;
      if (scenario === 'missing-audit') await db.getRepository(MemoryCurationWriteEntity).delete(write.id);
      if (scenario === 'changed-audit-scope') await db.getRepository(MemoryCurationWriteEntity).update(write.id, { scopeId: crypto.randomUUID() });
      if (scenario === 'missing-audit-payload') await db.getRepository(MemoryCurationWriteEntity).update(write.id, { request: {} });
      const service = new HistoryProviderDeletionService(
        db,
        { status: (id: string) => repo.findOneByOrFail({ id, principalId }) } as any,
        {} as any,
        {
          reconcileOperationalHistoricalSql: async (_input: unknown, authorize: () => Promise<void>, reconcile: (hash: string) => Promise<unknown>) => {
            await authorize();
            return reconcile(++reads === 1 ? intent.beforeHash : 'd'.repeat(64));
          },
          forgetOperationalHistoricalSql: async (_input: unknown, record: { path: string }, authorize: () => Promise<void>) => {
            await authorize();
            if (record.path === 'independent.md') independentChecked = true;
            return { published: false, removedPageIds: [] };
          },
        } as any,
      );
      await expect(service.cleanupOperationalSql(deletion.id)).rejects.toThrow();
      expect(reads).toBe(scenario === 'changed-store' ? 2 : 0);
      const saved = await repo.findOneByOrFail({ id: deletion.id });
      expect(saved.errorCode).toBe('SQL_CLEANUP_PENDING');
      expect(saved.providerOperations[0].sqlCleanup).toEqual(intent);
      expect(saved.providerOperations[0].errorCode).toBe('SQL_CLEANUP_PENDING');
      expect(saved.providerOperations[1].errorCode).toBe(independentError === 'SQL_CLEANUP_PENDING' ? undefined : independentError);
      expect(independentChecked).toBe(true);
    } finally {
      await db.destroy();
    }
  });
