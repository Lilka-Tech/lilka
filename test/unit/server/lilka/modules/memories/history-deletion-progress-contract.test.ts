import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { HistoryDeletionResponseSchema } from '@/server/lilka/memories/inbound/dtos/history-deletion.dto';
import { HistoryDeletionRouter, publicHistoryDeletion } from '@/server/lilka/memories/inbound/routers/history-deletion.router';

it('projects cleanup counters without exposing private task cursors or claiming complete erasure', async () => {
  const operation: any = {
    id: randomUUID(),
    state: 'local-removed',
    sourceIds: [],
    chronicleIds: [],
    providerOperations: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    errorCode: null,
    executionCleanup: { version: 6, state: 'tasks-processed', afterTaskId: 'PRIVATE_CURSOR', checkpointsPurged: 2, snapshotsPurged: 3, messagesPurged: 4 },
  };
  const result = HistoryDeletionResponseSchema.parse(publicHistoryDeletion(operation));
  expect(result.executionCleanup?.state).toBe('processed');
  expect(result.executionCleanup?.messages).toBe(4);
  expect(result.completeErasureVerified).toBe(false);
  operation.providerOperations = [
    {
      writeId: randomUUID(),
      backend: 'operational',
      scopeType: 'user',
      scopeId: randomUUID(),
      action: 'remove',
      state: 'logical-removed',
      residuals: 'present',
      checkpointEvidence: {
        checkpoint: 'a'.repeat(40),
        inspectedAt: new Date().toISOString(),
        commits: 2,
        objects: 12,
        privateBody: 'PRIVATE_EVIDENCE',
      },
    },
  ];
  const residual = HistoryDeletionResponseSchema.parse(publicHistoryDeletion(operation));
  expect(residual.providers[0]?.residuals).toBe('present');
  expect(residual.completeErasureVerified).toBe(false);
  expect(residual.providers[0]?.checkpointEvidence?.checkpoint).toBe('a'.repeat(40));
  expect(JSON.stringify(publicHistoryDeletion(operation))).not.toContain('PRIVATE_EVIDENCE');
  expect(JSON.stringify(result)).not.toContain('PRIVATE_CURSOR');
  operation.executionCleanup.version = 4;
  expect(publicHistoryDeletion(operation).executionCleanup?.state).toBe('pending');
  const calls: string[] = [];
  const router = new HistoryDeletionRouter(
    {
      removeLocalArtifacts: async () => {
        calls.push('local');
      },
      advanceExecutionCleanup: async () => {
        calls.push('execution');
      },
      status: async () => operation,
    } as any,
    {
      removeRecords: async () => {
        calls.push('remove');
      },
      reconcileRecords: async () => {
        calls.push('reconcile');
      },
      cleanupOperationalSql: async () => {
        calls.push('sql');
      },
    } as any,
  );
  await router.resume({ id: operation.id });
  expect(calls).toEqual(['local', 'execution', 'remove', 'reconcile', 'sql']);
});
