import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { MemoryBackendKind } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryDeletionResponseSchema } from '@/server/lilka/memories/inbound/dtos/history-deletion.dto';
import { publicHistoryDeletion } from '@/server/lilka/memories/inbound/routers/history-deletion.router';

it('exposes SQL progress without private hashes, page identifiers or claims of complete erasure', () => {
  const row = Object.assign(new HistoryDeletionEntity(), {
    id: crypto.randomUUID(),
    state: 'provider-pending',
    sourceIds: [],
    chronicleIds: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    errorCode: 'SQL_CLEANUP_PENDING',
    executionCleanup: null,
    providerOperations: [
      {
        writeId: crypto.randomUUID(),
        backend: MemoryBackendKind.OPERATIONAL,
        action: 'reassess',
        state: 'reassessed',
        residuals: 'present',
        sqlCleanup: {
          version: 1,
          state: 'unknown',
          beforeHash: 'a'.repeat(64),
          afterHash: 'b'.repeat(64),
          removedPageIds: ['c'.repeat(32)],
          reservedAt: new Date().toISOString(),
        },
      },
    ],
  });
  const result = HistoryDeletionResponseSchema.parse(publicHistoryDeletion(row));
  expect(result.providers[0].sqlCleanup).toMatchObject({ state: 'unknown', selectedVersions: 1, processedAt: null });
  expect(result.completeErasureVerified).toBe(false);
  expect(result.providers[0].residuals).toBe('present');
  expect(JSON.stringify(result)).not.toContain('beforeHash');
  expect(JSON.stringify(result)).not.toContain('afterHash');
  expect(JSON.stringify(result)).not.toContain('removedPageIds');
  const item = row.providerOperations[0];
  item.sqlCleanup!.state = 'processed';
  item.sqlCleanup!.processedAt = new Date().toISOString();
  expect(HistoryDeletionResponseSchema.parse(publicHistoryDeletion(row)).providers[0].sqlCleanup?.state).toBe('processed');
  expect(publicHistoryDeletion(row).completeErasureVerified).toBe(false);
});
