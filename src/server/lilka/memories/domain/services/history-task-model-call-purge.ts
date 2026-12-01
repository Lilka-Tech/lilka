import type { EntityManager } from 'typeorm';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { historyPrivateTaskInventory } from './history-private-task-inventory';

/** Remove arbitrary usage JSON, preserving lifecycle identity and source links. */
export async function purgeHistoryTaskModelCalls(manager: EntityManager, operationId: string, principalId: string, afterTaskId = '') {
  if (!manager.queryRunner?.isTransactionActive) throw new Error('Model call purge requires a transaction');
  const inventory = await historyPrivateTaskInventory(manager, operationId, principalId, afterTaskId);
  const ids = inventory.tasks.filter((task) => task.disposition === 'terminal-candidate').map((task) => task.id);
  if (!ids.length) return { purged: 0, hasMore: false };
  const rows: Array<{ id: string }> = await manager.query(
    `SELECT call.id FROM execution_model_call_entity call
    JOIN execution_trace_entity trace ON trace.id = call.executionId
    WHERE trace.taskId IN (${ids.map(() => '?').join(',')}) AND call.usage IS NOT NULL
    ORDER BY call.id LIMIT 101`,
    ids,
  );
  for (const row of rows.slice(0, 100)) await manager.getRepository(ExecutionModelCallEntity).update(row.id, { usage: null });
  return { purged: Math.min(rows.length, 100), hasMore: rows.length > 100 };
}
