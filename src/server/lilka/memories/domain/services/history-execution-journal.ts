import type { EntityManager } from 'typeorm';

export type HistoryJournalCursor = { traceId: string; sequence: number };
export type HistoryJournalEvent = { id: string; traceId: string; taskId: string; sequence: number; type: string; occurredAt: string };

/** Metadata only: private prompts, tool payloads and snapshots never enter this list. */
export async function listHistoryExecutionJournal(
  manager: EntityManager,
  input: {
    batchId: string;
    principalId: string;
    projectId?: string;
    cursor?: HistoryJournalCursor;
  },
): Promise<{ events: HistoryJournalEvent[]; nextCursor: HistoryJournalCursor | null }> {
  const rows: HistoryJournalEvent[] = await manager.query(
    `
    SELECT event.id, event.traceId, trace.taskId, event.sequence, event.type, event.occurredAt
    FROM trace_event_entity event
    JOIN execution_trace_entity trace ON trace.id = event.traceId
    JOIN task_entity task ON task.id = trace.taskId
    JOIN curation_batch_entity batch ON batch.id = json_extract(task.triggerExecution, '$.curation.batchId')
    WHERE batch.id = ?
      AND json_extract(batch.authority, '$.principalId') = ?
      AND json_extract(task.triggerExecution, '$.curation.principalId') = ?
      AND json_extract(batch.authority, '$.target.type') = ?
      AND json_extract(batch.authority, '$.target.id') = ?
      AND json_extract(task.triggerExecution, '$.curation.target.type') = json_extract(batch.authority, '$.target.type')
      AND json_extract(task.triggerExecution, '$.curation.target.id') = json_extract(batch.authority, '$.target.id')
      AND ${input.projectId ? 'trace.projectId = ? AND task.projectId = ?' : 'trace.projectId IS NULL AND task.projectId IS NULL AND trace.principalId = ? AND task.userProfileId = ?'}
      AND (trace.id > ? OR (trace.id = ? AND event.sequence > ?))
    ORDER BY trace.id ASC, event.sequence ASC LIMIT 51`,
    [
      input.batchId,
      input.principalId,
      input.principalId,
      input.projectId ? 'project' : 'user',
      input.projectId ?? input.principalId,
      input.projectId ?? input.principalId,
      input.projectId ?? input.principalId,
      input.cursor?.traceId ?? '',
      input.cursor?.traceId ?? '',
      input.cursor?.sequence ?? 0,
    ],
  );
  const events = rows.slice(0, 50),
    last = events.at(-1);
  return { events, nextCursor: rows.length > 50 && last ? { traceId: last.traceId, sequence: last.sequence } : null };
}
