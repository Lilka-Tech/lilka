import { createHash } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { replayStreamBudget, reserveStreamBytes, StreamRunRetention } from '@/server/shared/helpers/http/stream-resource-budget';
import { journalTranscriptReferenceFromParts } from '@/server/shared/helpers/journal-transcript-reference';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { StoredStreamPart } from '@/server/shared/types/message-generation.type';
import { CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE } from './conversation-orphan.helper';
import { inlineAssistantId } from './inline-child-journal';
import { retainTranscriptValue } from './journal-transcript-retention';
import { JournalTranscriptSourceService } from './journal-transcript-source.service';
import { preflightMessageJournalReference } from './message-journal-reference.service';
import { narrativePartText } from './stream-part-coalescence';

/** Materializes only committed journal parts; never resumes a provider or changes an existing assistant. */
@Injectable()
export class ConversationOrphanPrefixRecoveryService {
  constructor(
    private readonly dataSource: DataSource,
    @Optional() private readonly transcriptSource?: JournalTranscriptSourceService,
  ) {}

  async recover(runId: string): Promise<{ messageId: string | null }> {
    return this.recoverOwned(runId);
  }
  async recoverInline(owner: { runId: string; conversationId: string; principalId: string; projectId: string | null }): Promise<{ messageId: string | null }> {
    return this.recoverOwned(owner.runId, owner);
  }
  private async recoverOwned(
    runId: string,
    inline?: { conversationId: string; principalId: string; projectId: string | null },
  ): Promise<{ messageId: string | null }> {
    return runSerializedTransaction(
      this.dataSource,
      async (manager) => {
        const [run] = inline
          ? [{ id: runId, conversationId: inline.conversationId, status: 'running', errorCode: 'runtime_restart', startedAt: new Date().toISOString() }]
          : await manager.query('SELECT id,conversationId,status,errorCode,startedAt FROM conversation_generation_run_entity WHERE id=?', [runId]);
        if (inline) {
          const [owned] = await manager.query(
            `SELECT 1 FROM conversation_entity c LEFT JOIN project_entity p ON p.id=c.projectId
          WHERE c.id=? AND c.projectId IS ? AND (c.projectId IS NULL OR p.ownerId=?)
          AND EXISTS(SELECT 1 FROM message_entity u WHERE u.conversationId=c.id AND u.generationRunId=? AND u.role='user' AND u.actorUserId=?)`,
            [inline.conversationId, inline.projectId, inline.principalId, runId, inline.principalId],
          );
          if (!owned) throw new Error('INLINE_ORPHAN_OWNER_MISMATCH');
        }
        if (!run?.conversationId || (!['pending', 'running'].includes(run.status) && !(run.status === 'error' && run.errorCode === 'runtime_restart')))
          return { messageId: null };
        const traces = await manager.query(
          "SELECT id,principalId,projectId,status FROM execution_trace_entity WHERE conversationId=? AND generationRunId=? AND kind='conversation' ORDER BY createdAt,id LIMIT 2",
          [run.conversationId, runId],
        );
        if (traces.length > 1) throw new Error('ORPHAN_PREFIX_AMBIGUOUS_EXECUTION');
        const [existing] = await manager.query(
          "SELECT id,lifecycleStatus FROM message_entity WHERE conversationId=? AND generationRunId=? AND role='assistant' ORDER BY createdAt,id LIMIT 1",
          [run.conversationId, runId],
        );
        const trace = traces[0];
        if (inline && trace && (trace.projectId !== inline.projectId || (trace.principalId !== null && trace.principalId !== inline.principalId)))
          throw new Error('INLINE_ORPHAN_TRACE_OWNER_MISMATCH');
        let messageId: string | null = existing?.id ?? null;
        if (run.status === 'error' && messageId && trace?.status !== 'running') {
          const unlinked = trace
            ? await manager.query('SELECT 1 FROM response_part_batch_entity WHERE executionId=? AND messageId IS NULL LIMIT 1', [trace.id])
            : [];
          if (!unlinked.length) return { messageId };
        }
        const now = new Date().toISOString();
        if (trace && !messageId) {
          const retention = new StreamRunRetention();
          let parts: StoredStreamPart[] = [];
          let capturedText: string | undefined;
          let capturedPrincipal: string | undefined;
          let legacyProjection = false;
          let rowid = 0,
            lastCall: string | null = null;
          let releasePage: () => void = () => undefined;
          try {
            let captured = false;
            if (this.transcriptSource) {
              const columns = new Set((await manager.query('PRAGMA table_info(response_part_batch_entity)')).map((column: { name: string }) => column.name));
              const privateSchema = ['canonicalBody', 'canonicalDigest', 'canonicalByteLength'].every((column) => columns.has(column));
              const [inventory] = await manager.query(
                `SELECT count(*) batches,
                ${privateSchema ? 'coalesce(sum(CASE WHEN b.canonicalBody IS NOT NULL AND b.canonicalDigest IS NOT NULL AND b.canonicalByteLength IS NOT NULL THEN 1 ELSE 0 END),0)' : '0'} raw,
                ${privateSchema ? 'coalesce(sum(CASE WHEN b.canonicalBody IS NULL AND b.canonicalDigest IS NULL AND b.canonicalByteLength IS NULL THEN 1 ELSE 0 END),0)' : 'count(*)'} legacy
                FROM response_part_batch_entity b JOIN execution_model_call_entity c ON c.id=b.modelCallId AND c.executionId=b.executionId WHERE b.executionId=? AND c.phase<>'compaction'`,
                [trace.id],
              );
              if (Number(inventory.batches) && Number(inventory.raw) === Number(inventory.batches)) {
                const [user] = await manager.query(
                  "SELECT CASE WHEN length(CAST(actorUserId AS BLOB))<=256 THEN actorUserId ELSE NULL END actorUserId FROM message_entity WHERE conversationId=? AND generationRunId=? AND role='user' LIMIT 1",
                  [run.conversationId, runId],
                );
                const principalId = inline?.principalId ?? user?.actorUserId;
                if (!principalId) throw new Error('ORPHAN_RAW_PRINCIPAL_UNAVAILABLE');
                capturedPrincipal = principalId;
                const source = await this.transcriptSource.capture(
                  trace.id,
                  { ownerKind: inline ? 'inline-child' : 'conversation', conversationId: run.conversationId, generationRunId: runId, principalId },
                  (value) => {
                    retainTranscriptValue(retention, value);
                    parts = value.streamParts;
                    capturedText = value.text;
                  },
                );
                lastCall = source.anchor?.modelCallId ?? null;
                captured = true;
              } else if (Number(inventory.legacy) !== Number(inventory.batches)) {
                throw new Error('ORPHAN_MIXED_CANONICAL_REPRESENTATIONS');
              } else if (Number(inventory.batches)) {
                const [user] = await manager.query(
                  "SELECT CASE WHEN length(CAST(actorUserId AS BLOB))<=256 THEN actorUserId ELSE NULL END actorUserId,length(CAST(actorUserId AS BLOB))>256 oversized FROM message_entity WHERE conversationId=? AND generationRunId=? AND role='user' LIMIT 1",
                  [run.conversationId, runId],
                );
                if (user?.oversized || (user?.actorUserId && trace.principalId && user.actorUserId !== trace.principalId))
                  throw new Error('ORPHAN_PREFIX_OWNER_MISMATCH');
                const [conversation] = await manager.query('SELECT projectId FROM conversation_entity WHERE id=?', [run.conversationId]);
                if (!conversation || (conversation.projectId ?? null) !== (trace.projectId ?? null)) throw new Error('ORPHAN_PREFIX_OWNER_MISMATCH');
                const refs = await manager.query(
                  `SELECT 1 present FROM message_entity WHERE conversationId=? AND CASE WHEN length(CAST(streamParts AS BLOB))<=2048 THEN CASE WHEN json_valid(streamParts) THEN EXISTS(SELECT 1 FROM json_each(streamParts) ref WHERE json_extract(ref.value,'$.type')='journal-transcript-reference' AND json_extract(ref.value,'$.executionId')=?) ELSE 0 END ELSE 0 END LIMIT 1`,
                  [run.conversationId, trace.id],
                );
                if (refs.length) throw new Error('ORPHAN_CANONICAL_REFERENCE_UNAVAILABLE');
                legacyProjection = true;
              }
            }
            if (!captured) {
              releasePage = reserveStreamBytes(replayStreamBudget, 4 * 65536 * 2 + 2048);
              while (true) {
                const page = await manager.query(
                  `SELECT b.rowid AS cursor,b.modelCallId,b.partIndexStart,b.partIndexEnd,b.partCount,b.digest,b.purged,
              CASE WHEN b.byteLength<=65536 AND length(CAST(b.body AS BLOB))<=65536 THEN b.body ELSE NULL END AS body
              FROM response_part_batch_entity b JOIN execution_model_call_entity c ON c.id=b.modelCallId AND c.executionId=b.executionId
              WHERE b.executionId=? AND c.phase<>'compaction' AND b.rowid>? ORDER BY b.rowid LIMIT 4`,
                  [trace.id, rowid],
                );
                if (!page.length) break;
                for (const batch of page) {
                  if (batch.purged || typeof batch.body !== 'string' || createHash('sha256').update(batch.body).digest('hex') !== batch.digest)
                    throw new Error('ORPHAN_PREFIX_UNAVAILABLE');
                  const [previous] = await manager.query(
                    'SELECT partIndexEnd FROM response_part_batch_entity WHERE executionId=? AND modelCallId=? AND rowid<? ORDER BY rowid DESC LIMIT 1',
                    [trace.id, batch.modelCallId, batch.cursor],
                  );
                  const decoded = JSON.parse(batch.body);
                  if (
                    !Array.isArray(decoded) ||
                    !decoded.length ||
                    decoded.length !== batch.partCount ||
                    batch.partIndexEnd !== batch.partIndexStart + decoded.length - 1 ||
                    batch.partIndexStart !== (previous ? previous.partIndexEnd + 1 : 0)
                  )
                    throw new Error('ORPHAN_PREFIX_NONCONTIGUOUS');
                  for (let index = 0; index < decoded.length; index++) {
                    const part = decoded[index];
                    if (
                      part.partIndex !== batch.partIndexStart + index ||
                      typeof part.type !== 'string' ||
                      !part.payload ||
                      typeof part.payload !== 'object' ||
                      Array.isArray(part.payload)
                    )
                      throw new Error('ORPHAN_PREFIX_INVALID_PART');
                    retention.append(parts, {
                      ...part.payload,
                      type: part.type,
                    } as StoredStreamPart);
                  }
                  lastCall = batch.modelCallId;
                  rowid = batch.cursor;
                }
              }
            }
            if (parts.length) {
              // A deterministic primary key plus the transactional existing-message guard makes restart/retry idempotent.
              const bytes = createHash('sha256')
                .update('lilka-orphan-prefix:' + runId)
                .digest()
                .subarray(0, 16);
              bytes[6] = (bytes[6] & 15) | 0x50;
              bytes[8] = (bytes[8] & 63) | 0x80;
              const hex = bytes.toString('hex');
              const id = inline
                ? inlineAssistantId(runId)
                : `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
              let text = capturedText;
              if (text === undefined) {
                let bytes = 0;
                for (const part of parts) if (['text', 'text-delta'].includes(part.type)) bytes += Buffer.byteLength(narrativePartText(part)) * 4 + 256;
                retention.retainBytes(bytes);
                text = parts
                  .filter((part) => ['text', 'text-delta'].includes(part.type))
                  .map(narrativePartText)
                  .join('');
              }
              await manager.query(
                `INSERT INTO message_entity(id,role,content,streamParts,conversationId,generationRunId,executionId,modelCallId,lifecycleStatus,createdAt,failedAt,persistedAt,generationStartedAt,actorUserId${legacyProjection ? ',providerMetadata' : ''})
              SELECT ?,'assistant',?,?,?,?,?,?,'failed',?,?,?,?,?${legacyProjection ? ',?' : ''} WHERE NOT EXISTS(SELECT 1 FROM message_entity WHERE conversationId=? AND generationRunId=? AND role='assistant')`,
                [
                  id,
                  JSON.stringify(text),
                  JSON.stringify(parts),
                  run.conversationId,
                  runId,
                  trace.id,
                  lastCall,
                  now,
                  now,
                  now,
                  run.startedAt,
                  inline?.principalId ?? capturedPrincipal ?? trace.principalId ?? null,
                  ...(legacyProjection ? [JSON.stringify({ journalRecoveryRepresentation: 'legacy-redacted-recovery' })] : []),
                  run.conversationId,
                  runId,
                ],
              );
              const [saved] = await manager.query(
                "SELECT id FROM message_entity WHERE conversationId=? AND generationRunId=? AND role='assistant' ORDER BY createdAt,id LIMIT 1",
                [run.conversationId, runId],
              );
              messageId = saved?.id ?? null;
              if (!messageId) throw new Error('ORPHAN_PREFIX_NOT_COMMITTED');
              if (journalTranscriptReferenceFromParts(parts))
                await preflightMessageJournalReference(manager, { messageId, conversationId: run.conversationId });
            }
          } finally {
            releasePage();
            retention.clear();
            parts.length = 0;
          }
        }
        if (trace) {
          if (messageId) {
            await manager.query('UPDATE response_part_batch_entity SET messageId=? WHERE executionId=? AND messageId IS NULL', [messageId, trace.id]);
            await manager.query('UPDATE trace_event_entity SET messageId=? WHERE traceId=? AND modelCallId IS NOT NULL AND messageId IS NULL', [
              messageId,
              trace.id,
            ]);
          }
          await manager.query(
            "UPDATE execution_model_call_entity SET status='abandoned',completedAt=? WHERE executionId=? AND status IN ('prepared','sent','streaming')",
            [now, trace.id],
          );
          await manager.query("UPDATE execution_trace_entity SET status=?,completedAt=? WHERE id=? AND status='running'", [
            inline && existing?.lifecycleStatus === 'completed' ? 'completed' : 'failed',
            now,
            trace.id,
          ]);
        }
        if (!inline)
          await manager.query(
            "UPDATE conversation_generation_run_entity SET status='error',error=COALESCE(error,?),errorCode='runtime_restart',canResend=1,completedAt=? WHERE id=? AND status IN ('pending','running')",
            [CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE, now, runId],
          );
        return { messageId };
      },
      { waitForCapacity: true },
    );
  }
}
