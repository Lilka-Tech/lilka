import type { EntityManager } from 'typeorm';
import { historyPrivateTaskInventory } from './history-private-task-inventory';

/** Clears task evidence while preserving the immutable curation envelope. */
export async function purgeHistoryTaskPayloads(manager: EntityManager, operationId: string, principalId: string, afterTaskId = '') {
  if (!manager.queryRunner?.isTransactionActive) throw new Error('Task purge requires a transaction');
  const inventory = await historyPrivateTaskInventory(manager, operationId, principalId, afterTaskId);
  const ids = inventory.tasks.filter((task) => task.disposition === 'terminal-candidate').map((task) => task.id);
  let purged = 0;
  for (const id of ids) {
    const rows: Array<{ id: string }> = await manager.query(
      `SELECT id FROM task_entity WHERE id = ? AND
      (input IS NOT '' OR output IS NOT NULL OR attachments IS NOT NULL OR context IS NOT NULL
        OR agentFinalReport IS NOT NULL OR stepExecutions IS NOT '[]' OR terminalOutcome IS NOT NULL)`,
      [id],
    );
    if (!rows.length) continue;
    await manager.query(
      `UPDATE task_entity SET input = '', output = NULL, attachments = NULL, context = NULL,
      agentFinalReport = NULL, stepExecutions = '[]', terminalOutcome = NULL WHERE id = ?`,
      [id],
    );
    purged++;
  }
  return { purged, waitingTasks: inventory.tasks.length - ids.length, nextAfterTaskId: inventory.nextAfterId };
}
