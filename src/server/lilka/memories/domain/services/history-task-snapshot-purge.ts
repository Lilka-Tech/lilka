import type { EntityManager } from 'typeorm';
import { removeUnreferencedHistorySnapshotBodies } from './history-orphan-snapshot-bodies';
import { historyPrivateTaskInventory } from './history-private-task-inventory';

/** Internal, bounded purge stage; the caller must retain unresolved checkpoint
 * and active-task work. Not a physical-erasure or whole-task completion result.
 */
export async function purgeHistoryTaskSnapshots(manager: EntityManager, operationId: string, principalId: string, afterTaskId = '') {
  if (!manager.queryRunner?.isTransactionActive) throw new Error('Snapshot purge requires a transaction');
  const inventory = await historyPrivateTaskInventory(manager, operationId, principalId, afterTaskId);
  const terminalIds = inventory.tasks.filter((task) => task.disposition === 'terminal-candidate').map((task) => task.id);
  if (!terminalIds.length) return { purged: 0, remainingSnapshots: 0, waitingTasks: inventory.tasks.length, nextAfterTaskId: inventory.nextAfterId };
  const rows: Array<{ id: string; bodyDigest: string | null }> = await manager.query(
    `
    SELECT snapshot.id, snapshot.bodyDigest FROM context_snapshot_entity snapshot
    WHERE snapshot.taskId IN (${terminalIds.map(() => '?').join(',')})
      AND (snapshot.bodyDigest IS NOT NULL OR snapshot.context IS NOT NULL)
      AND snapshot.context IS NOT ?
      AND NOT EXISTS (SELECT 1 FROM context_checkpoint_entity checkpoint WHERE checkpoint.contextSnapshotId = snapshot.id)
    ORDER BY snapshot.id LIMIT 100`,
    [...terminalIds, JSON.stringify({ purged: true, reason: 'history-source-deletion' })],
  );
  const marker = JSON.stringify({ purged: true, reason: 'history-source-deletion' });
  for (const row of rows)
    await manager.query('UPDATE context_snapshot_entity SET context = ?, bodyDigest = NULL, byteLength = 0 WHERE id = ?', [marker, row.id]);
  await removeUnreferencedHistorySnapshotBodies(
    manager,
    rows.map((row) => row.bodyDigest).filter((digest): digest is string => !!digest),
  );
  const [remaining]: Array<{ count: number }> = await manager.query(
    `SELECT count(*) AS count FROM context_snapshot_entity
    WHERE taskId IN (${terminalIds.map(() => '?').join(',')})
      AND (bodyDigest IS NOT NULL OR context IS NOT NULL) AND context IS NOT ?`,
    [...terminalIds, marker],
  );
  return {
    purged: rows.length,
    remainingSnapshots: remaining!.count,
    waitingTasks: inventory.tasks.length - terminalIds.length,
    nextAfterTaskId: inventory.nextAfterId,
  };
}
