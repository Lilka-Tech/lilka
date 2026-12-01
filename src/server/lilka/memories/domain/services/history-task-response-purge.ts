import type { EntityManager } from 'typeorm';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { historyPrivateTaskInventory } from './history-private-task-inventory';

/** Removes response payloads while retaining immutable replay tombstones. */
export async function purgeHistoryTaskResponses(manager: EntityManager, operationId: string, principalId: string, afterTaskId = '') {
  if (!manager.queryRunner?.isTransactionActive) throw new Error('Response purge requires a transaction');
  const inventory = await historyPrivateTaskInventory(manager, operationId, principalId, afterTaskId);
  const ids = inventory.tasks.filter((task) => task.disposition === 'terminal-candidate').map((task) => task.id);
  if (!ids.length) return { purged: 0, hasMoreResponses: false, waitingTasks: inventory.tasks.length, nextAfterTaskId: inventory.nextAfterId };
  const rows: Array<{ id: string }> = await manager.query(
    `SELECT batch.id FROM response_part_batch_entity batch
    JOIN execution_trace_entity trace ON trace.id = batch.executionId
    WHERE trace.taskId IN (${ids.map(() => '?').join(',')}) AND (batch.body IS NOT NULL OR batch.purged = 0)
    ORDER BY batch.id LIMIT 101`,
    ids,
  );
  for (const row of rows.slice(0, 100)) {
    await manager.getRepository(ResponsePartBatchEntity).update(row.id, {
      body: null,
      purged: true,
      purgedAt: new Date(),
      purgeReason: 'history-source-deletion',
    });
  }
  return {
    purged: Math.min(rows.length, 100),
    hasMoreResponses: rows.length > 100,
    waitingTasks: inventory.tasks.length - ids.length,
    nextAfterTaskId: inventory.nextAfterId,
  };
}
