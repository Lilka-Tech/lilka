import type { EntityManager } from 'typeorm';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { historyPrivateTaskInventory } from './history-private-task-inventory';

/** Bounded event payload cleanup; sequence/identity remain for traceability. */
export async function purgeHistoryTaskEvents(manager: EntityManager, operationId: string, principalId: string, afterTaskId = '') {
  if (!manager.queryRunner?.isTransactionActive) throw new Error('Event purge requires a transaction');
  const inventory = await historyPrivateTaskInventory(manager, operationId, principalId, afterTaskId);
  const ids = inventory.tasks.filter((task) => task.disposition === 'terminal-candidate').map((task) => task.id);
  if (!ids.length) return { purged: 0, hasMoreEvents: false, waitingTasks: inventory.tasks.length, nextAfterTaskId: inventory.nextAfterId };
  const marker = { purged: true, reason: 'history-source-deletion' };
  const rows: Array<{ id: string }> = await manager.query(
    `SELECT event.id FROM trace_event_entity event
    JOIN execution_trace_entity trace ON trace.id = event.traceId
    WHERE trace.taskId IN (${ids.map(() => '?').join(',')})
      AND (event.payload IS NOT ? OR event.redactionMetadata IS NOT NULL)
    ORDER BY event.id LIMIT 101`,
    [...ids, JSON.stringify(marker)],
  );
  for (const row of rows.slice(0, 100)) {
    await manager.getRepository(TraceEventEntity).update(row.id, { payload: marker, redactionMetadata: null });
  }
  return {
    purged: Math.min(rows.length, 100),
    hasMoreEvents: rows.length > 100,
    waitingTasks: inventory.tasks.length - ids.length,
    nextAfterTaskId: inventory.nextAfterId,
  };
}
