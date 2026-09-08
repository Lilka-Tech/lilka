import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { CurationBatchService } from '@/server/lilka/memories/domain/services/curation-batch.service';
import { curationCompletionState } from '@/server/lilka/memories/domain/services/curation-completion';

it('retains provider uncertainty and failure even when an acknowledged handoff completes the task', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [CurationBatchEntity, MemoryCurationWriteEntity],
  }).initialize();
  try {
    const batches = new CurationBatchService(db);
    const writes = db.getRepository(MemoryCurationWriteEntity);
    for (const [status, expected] of [
      ['unknown', 'unknown'],
      ['running', 'unknown'],
      ['failed', 'partial'],
      ['completed', 'completed'],
    ] as const) {
      const owner = randomUUID(),
        sourceId = randomUUID();
      const batch = await batches.enqueue({
        purpose: 'memory',
        authority: { principalId: owner, target: { type: MemoryStoreScopeType.USER, id: owner }, policyVersion: 1 },
        sources: [
          {
            id: sourceId,
            kind: 'conversation',
            hash: 'a'.repeat(64),
            observedAt: new Date().toISOString(),
            localDate: '2026-09-08',
          },
        ],
      });
      const claimed = await batches.claim(batch.id, owner);
      expect(claimed).not.toBeNull();
      for (const backend of [MemoryBackendKind.OPERATIONAL, MemoryBackendKind.INVESTIGATIVE]) {
        await writes.save(
          writes.create({
            taskId: randomUUID(),
            triggerExecutionId: randomUUID(),
            batchId: batch.id,
            backend,
            scopeType: MemoryStoreScopeType.USER,
            scopeId: owner,
            operation: 'synthetic-operation',
            requestHash: randomUUID(),
            sourceIds: [sourceId],
            status: backend === MemoryBackendKind.OPERATIONAL ? 'completed' : status,
          }),
        );
      }
      const before = await writes.findBy({ batchId: batch.id });
      const completion = curationCompletionState(claimed!, true, before, []);
      expect(await batches.finish(batch.id, claimed!.leaseToken!, completion)).toBe(expected);
      expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batch.id })).state).toBe(expected);
      const after = await writes.findBy({ batchId: batch.id });
      expect(after.map((row) => [row.id, row.status, row.sourceIds])).toEqual(before.map((row) => [row.id, row.status, row.sourceIds]));
    }
  } finally {
    await db.destroy();
  }
});
