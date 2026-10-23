import { ConflictException, NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
export type ClosedExecutionDetailInput = { conversationId: string; runId: string; offset?: number; sourceVersion?: string };
/** Explicit reveal: scoped SQL projection, bounded UTF-8 page, no full canonical hydration. */
export async function readClosedExecutionDetails(db: DataSource, input: ClosedExecutionDetailInput) {
  const offset = input.offset ?? 0;
  if (!Number.isSafeInteger(offset) || offset < 0 || (offset > 0 && !input.sourceVersion)) throw new ConflictException('CLOSED_DETAILS_CURSOR_INVALID');
  const [row] = await db.query(
    `SELECT status,
    status||':'||COALESCE(checkpointVersion,0)||':'||updatedAt AS sourceVersion,
    length(CAST(COALESCE(closedCheckpoint,'{}') AS BLOB)) AS totalBytes,
    length(COALESCE(closedCheckpoint,'{}')) AS totalCharacters,
    CASE WHEN length(CAST(COALESCE(closedCheckpoint,'{}') AS BLOB))<=1048576 THEN substr(COALESCE(closedCheckpoint,'{}'),?,16384) ELSE NULL END AS text
    FROM conversation_generation_run_entity WHERE id=? AND conversationId=? AND executorKind='closed'`,
    [offset + 1, input.runId, input.conversationId],
  );
  if (!row) throw new NotFoundException('Closed execution does not belong to conversation');
  if (!['completed', 'cancelled', 'error', 'waiting_input'].includes(row.status)) throw new ConflictException('CLOSED_DETAILS_NOT_COMMITTED');
  if (row.text === null) throw new ConflictException('CLOSED_DETAILS_OVERSIZE_LEGACY_CONTENT');
  if (input.sourceVersion && input.sourceVersion !== row.sourceVersion) throw new ConflictException('CLOSED_DETAILS_SOURCE_CHANGED');
  if (offset > row.totalCharacters) throw new ConflictException('CLOSED_DETAILS_CURSOR_INVALID');
  return {
    conversationId: input.conversationId,
    runId: input.runId,
    text: String(row.text),
    offset,
    nextOffset: offset + 16384 < row.totalCharacters ? offset + 16384 : null,
    totalCharacters: Number(row.totalCharacters),
    totalBytes: Number(row.totalBytes),
    sourceVersion: String(row.sourceVersion),
    status: String(row.status),
    encoding: 'utf8' as const,
  };
}
export function closedStreamPresentation<T extends object>(
  value: T,
  reference: { conversationId: string | undefined; runId: string; observationIndex?: number },
) {
  const bytes = Buffer.byteLength(JSON.stringify(value));
  if (bytes <= 32 * 1024) return value;
  return {
    presentationOmitted: true as const,
    reason: 'CLOSED_PRESENTATION_BUDGET_EXCEEDED',
    originalBytes: bytes,
    detailReference: { endpoint: 'messageRouter.queryConversationClosedExecutionDetails', ...reference },
  };
}
