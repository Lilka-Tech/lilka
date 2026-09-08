import type { EntityManager } from 'typeorm';
import { z } from 'zod';

/** Metadata-only inventory for the persisted, owned deletion operation.
 * Callers must recheck ownership and task quiescence before removing payloads.
 */
export async function historyPrivateTaskInventory(manager: EntityManager, operationId: string, principalId: string, afterId = '') {
  z.string().uuid().parse(operationId);
  z.string().uuid().parse(principalId);
  if (afterId) z.string().uuid().parse(afterId);
  const rows: Array<{ id: string; status: string; executionRunnerId: string | null; batchState: string }> = await manager.query(
    `
    SELECT DISTINCT task.id, task.status, task.executionRunnerId, batch.state AS batchState
    FROM history_deletion_entity deletion
    JOIN json_each(deletion.batchIds) selected
    JOIN curation_batch_entity batch ON batch.id = selected.value
    JOIN task_entity task ON json_extract(task.triggerExecution, '$.curation.batchId') = batch.id
    WHERE deletion.id = ? AND deletion.principalId = ?
      AND json_extract(batch.authority, '$.principalId') = deletion.principalId
      AND json_extract(task.triggerExecution, '$.curation.principalId') = deletion.principalId
      AND json_extract(task.triggerExecution, '$.curation.target.type') = json_extract(batch.authority, '$.target.type')
      AND json_extract(task.triggerExecution, '$.curation.target.id') = json_extract(batch.authority, '$.target.id')
      AND task.id > ?
    ORDER BY task.id LIMIT 101`,
    [operationId, principalId, afterId],
  );
  const page = rows.slice(0, 100);
  return {
    tasks: page.map((row) => ({
      id: row.id,
      disposition:
        row.batchState !== 'cancelled'
          ? ('wait-for-revocation' as const)
          : !row.executionRunnerId && ['completed', 'failed', 'cancelled'].includes(row.status)
            ? ('terminal-candidate' as const)
            : ('wait-for-stop' as const),
    })),
    nextAfterId: rows.length > 100 ? page[99]!.id : null,
  };
}
