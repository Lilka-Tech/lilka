import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryProviderDeletionService } from '@/server/lilka/memories/domain/services/history-provider-deletion.service';

for (const scenario of ['account', 'project-folder', 'revoked'] as const)
  it(`SQL cleanup rejects ${scenario} change before publication`, async () => {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [HistoryDeletionEntity, MemoryCurationWriteEntity],
    }).initialize();
    try {
      const principalId = crypto.randomUUID(),
        scopeId = crypto.randomUUID();
      const repo = db.getRepository(HistoryDeletionEntity);
      const write = await db.getRepository(MemoryCurationWriteEntity).save({
        taskId: crypto.randomUUID(),
        triggerExecutionId: crypto.randomUUID(),
        backend: MemoryBackendKind.OPERATIONAL,
        scopeType: MemoryStoreScopeType.PROJECT,
        scopeId,
        operation: 'memory_write_page',
        requestHash: crypto.randomUUID(),
        request: { path: 'fact.md', body: 'obsolete synthetic fact' },
        sourceIds: [],
        status: 'completed',
      });
      const deletion = await repo.save({
        principalId,
        requestKey: crypto.randomUUID(),
        sourceIds: [],
        chronicleIds: [],
        batchIds: [],
        state: 'provider-pending',
        providerOperations: [
          {
            writeId: write.id,
            backend: write.backend,
            scopeType: write.scopeType,
            scopeId,
            removedSourceIds: [],
            retainedSourceIds: [],
            action: 'reassess',
            state: 'reassessed',
            residuals: 'present',
          },
        ],
      });
      let changed = false,
        published = false;
      const sharedProject = { id: scopeId, localFolderPath: '/synthetic/authorized' };
      const service = new HistoryProviderDeletionService(
        db,
        {
          status: async (id: string) => {
            if (changed && scenario === 'account') throw new Error('account changed');
            return repo.findOneByOrFail({ id, principalId });
          },
        } as any,
        {
          assertProject: async () => {
            if (changed && scenario === 'revoked') throw new Error('permission revoked');
            if (changed && scenario === 'project-folder') sharedProject.localFolderPath = '/synthetic/other';
            return sharedProject;
          },
        } as any,
        {
          forgetOperationalHistoricalSql: async (_input: unknown, _record: unknown, authorize: () => Promise<void>) => {
            changed = true;
            await authorize();
            published = true;
            return { published: false, removedPageIds: [] };
          },
        } as any,
      );
      await expect(service.cleanupOperationalSql(deletion.id)).rejects.toThrow();
      expect(published).toBe(false);
      expect((await repo.findOneByOrFail({ id: deletion.id })).providerOperations[0].sqlCleanup).toBeUndefined();
      expect((await repo.findOneByOrFail({ id: deletion.id })).errorCode).toBe('SQL_CLEANUP_PENDING');
    } finally {
      await db.destroy();
    }
  });
