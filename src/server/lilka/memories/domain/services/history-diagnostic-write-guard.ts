import { isDeepStrictEqual } from 'node:util';
import type { EntityManager } from 'typeorm';

/** Undefined means an omitted patch field, not permission to replace authority. */
export function assertHistoryCurationEnvelopeUnchanged(
  previous: { curation?: unknown } | null | undefined,
  proposed: { curation?: unknown } | null | undefined,
): void {
  if (proposed === undefined) return;
  if ((previous?.curation || proposed?.curation) && !isDeepStrictEqual(previous, proposed)) {
    throw new Error('Curation execution envelope is immutable');
  }
}

export class HistoryDiagnosticRevokedError extends Error {
  constructor() {
    super('Curation diagnostic evidence is revoked');
    this.name = 'HistoryDiagnosticRevokedError';
  }
}

/** Must run in the same transaction as the diagnostic payload write. */
export async function assertHistoryDiagnosticWriteAllowed(manager: EntityManager, taskId: string): Promise<void> {
  if (!manager.queryRunner?.isTransactionActive) throw new Error('Diagnostic authorization requires a transaction');
  const rows: Array<{ curation: string | null; principalId: string | null; batchPrincipal: string | null; state: string | null }> = await manager.query(
    `
    SELECT json_extract(task.triggerExecution, '$.curation') AS curation,
      json_extract(task.triggerExecution, '$.curation.principalId') AS principalId,
      json_extract(batch.authority, '$.principalId') AS batchPrincipal, batch.state
    FROM task_entity task LEFT JOIN curation_batch_entity batch
      ON batch.id = json_extract(task.triggerExecution, '$.curation.batchId')
      AND json_extract(batch.authority, '$.target.type') = json_extract(task.triggerExecution, '$.curation.target.type')
      AND json_extract(batch.authority, '$.target.id') = json_extract(task.triggerExecution, '$.curation.target.id')
    WHERE task.id = ?`,
    [taskId],
  );
  const task = rows[0];
  if (!task) throw new Error('Diagnostic task no longer exists');
  if (task.curation && (!task.principalId || task.principalId !== task.batchPrincipal || !task.state || task.state === 'cancelled')) {
    throw new HistoryDiagnosticRevokedError();
  }
}
