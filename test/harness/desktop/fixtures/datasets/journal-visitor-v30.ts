// Frozen V30 method comparator; source SHA256 d86a51a528bfdb37d207de6809921d3a6cec831e9bc45325d001d208601cccd9; method bytes copied verbatim before V31. Test-only, no product dispatch.
import { createHash } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { JournalReplayCursorError } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { replayStreamBudget, reserveStreamBytes } from '@/server/shared/helpers/http/stream-resource-budget';
export class JournalVisitorV30 {
  constructor(private readonly dataSource: DataSource) {}
  async visitCommittedConversationParts(
    executionId: string,
    visit: (part: import('@/server/shared/types/message-generation.type').StoredStreamPart) => void,
    options?: { throughSequence?: number; modelCallKeyPrefix?: string; canonical?: boolean },
  ): Promise<void> {
    if (options?.throughSequence !== undefined && (!Number.isSafeInteger(options.throughSequence) || options.throughSequence < 0))
      throw new JournalReplayCursorError('Invalid committed prefix watermark');
    if (options?.modelCallKeyPrefix !== undefined && (!options.modelCallKeyPrefix.length || options.modelCallKeyPrefix.length > 512))
      throw new JournalReplayCursorError('Invalid committed call family');
    const release = reserveStreamBytes(replayStreamBudget, 4 * 65536 * 4 + 2048);
    try {
      let rowid = 0,
        sequence = 0;
      for (;;) {
        const rows = await this.dataSource.query(
          `SELECT b.rowid AS cursor,${options?.throughSequence !== undefined ? 'pinned_event.sequence' : '0'} AS eventSequence,b.modelCallId,b.partIndexStart,b.partIndexEnd,b.partCount,${options?.canonical ? 'b.canonicalDigest' : 'b.digest'} digest,b.purged,
        CASE WHEN ${options?.canonical ? 'b.canonicalByteLength' : 'b.byteLength'}<=65536 AND length(CAST(${options?.canonical ? 'b.canonicalBody' : 'b.body'} AS BLOB))<=65536 THEN ${options?.canonical ? 'b.canonicalBody' : 'b.body'} ELSE NULL END AS body
        ${options?.throughSequence !== undefined ? 'FROM trace_event_entity pinned_event CROSS JOIN response_part_batch_entity b ON b.eventId=pinned_event.id AND b.executionId=pinned_event.traceId AND b.modelCallId=pinned_event.modelCallId' : 'FROM response_part_batch_entity b NOT INDEXED'} CROSS JOIN execution_model_call_entity c ON c.id=b.modelCallId AND c.executionId=b.executionId
        WHERE ${options?.throughSequence !== undefined ? 'pinned_event.traceId=? AND pinned_event.sequence>=? AND pinned_event.sequence<=? AND (pinned_event.sequence>? OR b.rowid>?)' : 'b.executionId=? AND b.rowid>?'} AND c.phase<>'compaction' ${options?.modelCallKeyPrefix ? 'AND substr(c.idempotencyKey,1,?)=?' : ''} ORDER BY ${options?.throughSequence !== undefined ? 'pinned_event.sequence,b.rowid' : 'b.rowid'} LIMIT 4`,
          [
            ...(options?.throughSequence !== undefined ? [executionId, sequence, options.throughSequence, sequence, rowid] : [executionId, rowid]),
            ...(options?.modelCallKeyPrefix ? [options.modelCallKeyPrefix.length, options.modelCallKeyPrefix] : []),
          ],
        );
        if (!rows.length) return;
        for (const batch of rows) {
          if (batch.purged || typeof batch.body !== 'string' || createHash('sha256').update(batch.body).digest('hex') !== batch.digest)
            throw new Error('COMMITTED_CONVERSATION_PREFIX_UNAVAILABLE');
          const [previous] = await this.dataSource.query(
            `SELECT prior.partIndexEnd FROM response_part_batch_entity prior ${options?.throughSequence !== undefined ? 'CROSS JOIN trace_event_entity pe ON pe.id=prior.eventId AND pe.traceId=prior.executionId AND pe.modelCallId=prior.modelCallId' : ''} WHERE prior.executionId=? AND prior.modelCallId=? AND prior.partIndexStart<? AND prior.rowid<? ${options?.throughSequence !== undefined ? 'AND pe.sequence<?' : ''} ORDER BY prior.partIndexStart DESC LIMIT 1`,
            [executionId, batch.modelCallId, batch.partIndexStart, batch.cursor, ...(options?.throughSequence !== undefined ? [batch.eventSequence] : [])],
          );
          const duplicate = await this.dataSource.query(
            `SELECT 1 duplicate FROM response_part_batch_entity prior ${options?.throughSequence !== undefined ? 'CROSS JOIN trace_event_entity pe ON pe.id=prior.eventId AND pe.traceId=prior.executionId AND pe.modelCallId=prior.modelCallId' : ''} WHERE prior.executionId=? AND prior.modelCallId=? AND prior.partIndexStart=? AND prior.rowid<? ${options?.throughSequence !== undefined ? 'AND pe.sequence<?' : ''} LIMIT 1`,
            [executionId, batch.modelCallId, batch.partIndexStart, batch.cursor, ...(options?.throughSequence !== undefined ? [batch.eventSequence] : [])],
          );
          if (duplicate.length) throw new Error('COMMITTED_CONVERSATION_PREFIX_NONCONTIGUOUS');
          const parts = JSON.parse(batch.body);
          if (
            !Array.isArray(parts) ||
            !parts.length ||
            parts.length !== batch.partCount ||
            batch.partIndexStart !== (previous ? previous.partIndexEnd + 1 : 0) ||
            batch.partIndexEnd !== batch.partIndexStart + parts.length - 1
          )
            throw new Error('COMMITTED_CONVERSATION_PREFIX_NONCONTIGUOUS');
          for (const [index, part] of parts.entries()) {
            if (
              part.partIndex !== batch.partIndexStart + index ||
              typeof part.type !== 'string' ||
              !part.payload ||
              typeof part.payload !== 'object' ||
              Array.isArray(part.payload)
            )
              throw new Error('COMMITTED_CONVERSATION_PREFIX_INVALID_PART');
            visit({ ...part.payload, type: part.type });
          }
          rowid = batch.cursor;
          sequence = batch.eventSequence;
        }
      }
    } finally {
      release();
    }
  }
}
