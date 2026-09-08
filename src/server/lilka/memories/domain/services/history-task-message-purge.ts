import type { EntityManager } from 'typeorm';
import { historyPrivateTaskInventory } from './history-private-task-inventory';

/** Bounded owned-task payload removal; does not remove copies in other artifacts. */
export async function purgeHistoryTaskMessages(manager: EntityManager, operationId: string, principalId: string, afterTaskId = '') {
  if (!manager.queryRunner?.isTransactionActive) throw new Error('Message purge requires a transaction');
  const inventory = await historyPrivateTaskInventory(manager, operationId, principalId, afterTaskId);
  const ids = inventory.tasks.filter((task) => task.disposition === 'terminal-candidate').map((task) => task.id);
  if (!ids.length) return { purged: 0, hasMoreMessages: false, waitingTasks: inventory.tasks.length, nextAfterTaskId: inventory.nextAfterId };
  const marker = 'history-source-deletion';
  const rows: Array<{ id: string }> = await manager.query(
    `SELECT id FROM message_entity
    WHERE taskId IN (${ids.map(() => '?').join(',')})
      AND (contextExclusionReason IS NOT ? OR content IS NOT ? OR input IS NOT NULL OR output IS NOT NULL
        OR streamParts IS NOT NULL OR providerMetadata IS NOT NULL OR providerOptions IS NOT NULL OR usage IS NOT NULL)
    ORDER BY id LIMIT 101`,
    [...ids, marker, JSON.stringify('')],
  );
  for (const row of rows.slice(0, 100)) {
    await manager.query(
      `UPDATE message_entity SET content = ?, input = NULL, output = NULL,
      streamParts = NULL, providerMetadata = NULL, providerOptions = NULL, usage = NULL, finishReason = NULL,
      contextExcluded = 1, contextExclusionReason = ?, contextExcludedAt = datetime('now') WHERE id = ?`,
      [JSON.stringify(''), marker, row.id],
    );
  }
  return {
    purged: Math.min(rows.length, 100),
    hasMoreMessages: rows.length > 100,
    waitingTasks: inventory.tasks.length - ids.length,
    nextAfterTaskId: inventory.nextAfterId,
  };
}
