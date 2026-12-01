import type { EntityManager } from 'typeorm';
import { ContextCheckpointEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint.entity';
import { ContextCheckpointPointerEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint-pointer.entity';
import { historyPrivateTaskInventory } from './history-private-task-inventory';

/** Bounded internal stage. Retains identity/provenance, not physical-erasure proof.
 * Conversation-owned derivatives require their own authorized reassessment.
 */
export async function purgeHistoryTaskCheckpoints(manager: EntityManager, operationId: string, principalId: string, afterTaskId = '') {
  if (!manager.queryRunner?.isTransactionActive) throw new Error('Checkpoint purge requires a transaction');
  const inventory = await historyPrivateTaskInventory(manager, operationId, principalId, afterTaskId);
  const ids = inventory.tasks.filter((task) => task.disposition === 'terminal-candidate').map((task) => task.id);
  if (!ids.length) return { purged: 0, hasMoreCheckpoints: false, waitingTasks: inventory.tasks.length, nextAfterTaskId: inventory.nextAfterId };
  const rows: Array<{ id: string }> = await manager.query(
    `
    SELECT checkpoint.id FROM context_checkpoint_entity checkpoint
    JOIN execution_trace_entity trace ON checkpoint.ownerType = 'execution' AND checkpoint.ownerId = trace.id
    WHERE trace.taskId IN (${ids.map(() => '?').join(',')})
      AND (checkpoint.failure IS NOT ? OR checkpoint.summary IS NOT NULL OR checkpoint.contextSnapshotId IS NOT NULL)
    ORDER BY checkpoint.id LIMIT 101`,
    [...ids, JSON.stringify({ code: 'HISTORY_SOURCE_DELETED' })],
  );
  const selected = rows.slice(0, 100);
  for (const row of selected) {
    await manager.getRepository(ContextCheckpointEntity).update(row.id, {
      status: 'failed',
      reason: 'history-source-deletion',
      summary: null,
      modelMetadata: null,
      sourceReferences: [],
      retainedSourceReferences: [],
      sourceStartReference: null,
      sourceEndReference: null,
      contextSnapshotId: null,
      tokensBefore: 0,
      summaryTokens: 0,
      retainedTokens: 0,
      tokensAfter: 0,
      failure: { code: 'HISTORY_SOURCE_DELETED' },
    });
    await manager.getRepository(ContextCheckpointPointerEntity).delete({ activeCheckpointId: row.id });
  }
  return {
    purged: selected.length,
    hasMoreCheckpoints: rows.length > 100,
    waitingTasks: inventory.tasks.length - ids.length,
    nextAfterTaskId: inventory.nextAfterId,
  };
}
