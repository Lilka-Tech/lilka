import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { replayStreamBudget, reserveStreamBytes, runRetentionBudget, StreamRunRetention } from '@/server/shared/helpers/http/stream-resource-budget';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { JournalTranscriptReferencePart, StoredStreamPart } from '@/server/shared/types/message-generation.type';
import { ContextSourceOwner } from './context-source-owner';
import { retainTranscriptValue } from './journal-transcript-retention';
import { isEphemeralStreamPartType, mergePersistableStreamParts, narrativePartText } from './stream-part-coalescence';
export type JournalTranscriptOwner = { principalId: string } & (
  | {
      ownerKind: 'conversation' | 'inline-child';
      conversationId: string;
      generationRunId: string;
    }
  | {
      ownerKind: 'task';
      taskId: string;
      taskInputMessageId: string;
      taskStepKey: string;
    }
);
/** Produces a pinned committed source; callers settle their producer before capture. */
@Injectable()
export class JournalTranscriptSourceService {
  constructor(
    private readonly db: DataSource,
    private readonly journal: ExecutionJournalService,
  ) {}
  private async scope(executionId: string, owner: JournalTranscriptOwner) {
    const releaseMetadata = reserveStreamBytes(replayStreamBudget, 16 * 1024);
    try {
      const [trace] = await this.db.query(
        `SELECT ${['id', 'projectId', 'principalId', 'conversationId', 'generationRunId', 'taskId'].map((key) => `CASE WHEN length(CAST(${key} AS BLOB))<=256 THEN ${key} ELSE NULL END AS ${key}`).join(',')} FROM execution_trace_entity WHERE id=?`,
        [executionId],
      );
      if (!trace || !owner.principalId) throw new Error('JOURNAL_TRANSCRIPT_OWNER_INVALID');
      if (owner.ownerKind === 'task') {
        const [user] = await this.db.query(
          "SELECT CASE WHEN length(CAST(taskId AS BLOB))<=256 THEN taskId END taskId,CASE WHEN length(CAST(stepId AS BLOB))<=256 THEN stepId END stepId,CASE WHEN length(CAST(actorUserId AS BLOB))<=256 THEN actorUserId END actorUserId FROM message_entity WHERE id=? AND role='user'",
          [owner.taskInputMessageId],
        );
        if (
          !user ||
          user.taskId !== owner.taskId ||
          trace.taskId !== owner.taskId ||
          user.actorUserId !== owner.principalId ||
          (user.stepId !== null && user.stepId !== owner.taskStepKey)
        )
          throw new Error('JOURNAL_TRANSCRIPT_OWNER_INVALID');
      } else {
        const [user] = await this.db.query(
          "SELECT CASE WHEN length(CAST(actorUserId AS BLOB))<=256 THEN actorUserId END actorUserId FROM message_entity WHERE conversationId=? AND generationRunId=? AND role='user' LIMIT 1",
          [owner.conversationId, owner.generationRunId],
        );
        if (trace.conversationId !== owner.conversationId || trace.generationRunId !== owner.generationRunId || user?.actorUserId !== owner.principalId)
          throw new Error('JOURNAL_TRANSCRIPT_OWNER_INVALID');
      }
      if (trace.principalId !== owner.principalId) {
        if (trace.principalId !== null || !trace.projectId) throw new Error('JOURNAL_TRANSCRIPT_OWNER_INVALID');
        await runSerializedTransaction(this.db, async (manager) => {
          const [project] = await manager.query('SELECT CASE WHEN length(CAST(ownerId AS BLOB))<=256 THEN ownerId END ownerId FROM project_entity WHERE id=?', [
            trace.projectId,
          ]);
          if (project?.ownerId !== owner.principalId) throw new Error('JOURNAL_TRANSCRIPT_OWNER_INVALID');
          await manager.query('UPDATE execution_trace_entity SET principalId=? WHERE id=? AND principalId IS NULL AND projectId=?', [
            owner.principalId,
            executionId,
            trace.projectId,
          ]);
          const [bound] = await manager.query(
            'SELECT CASE WHEN length(CAST(principalId AS BLOB))<=256 THEN principalId END principalId FROM execution_trace_entity WHERE id=?',
            [executionId],
          );
          if (bound?.principalId !== owner.principalId) throw new Error('JOURNAL_TRANSCRIPT_OWNER_INVALID');
        });
      }
      const modelCallKeyPrefix =
        owner.ownerKind === 'task' ? `task:${owner.taskId}:step:${owner.taskStepKey}:message:${owner.taskInputMessageId}:backend:` : undefined;
      const [stats] = await this.db.query(
        `SELECT COALESCE(MAX(e.sequence),0) throughSequence,COALESCE(SUM(length(CAST(b.canonicalBody AS BLOB))),0) bytes,COALESCE(SUM(b.partCount),0) parts,COUNT(*) batchCount,SUM(CASE WHEN b.canonicalBody IS NULL OR b.canonicalDigest IS NULL OR b.canonicalByteLength IS NULL THEN 1 ELSE 0 END) missingCanonical,CASE WHEN length(CAST(MIN(e.occurredAt) AS BLOB))<=64 THEN MIN(e.occurredAt) END firstPartAt,CASE WHEN length(CAST(MAX(e.occurredAt) AS BLOB))<=64 THEN MAX(e.occurredAt) END lastPartAt FROM response_part_batch_entity b JOIN trace_event_entity e ON e.id=b.eventId AND e.traceId=b.executionId AND e.modelCallId=b.modelCallId JOIN execution_model_call_entity c ON c.id=b.modelCallId AND c.executionId=b.executionId WHERE b.executionId=? AND c.phase<>'compaction' ${modelCallKeyPrefix ? 'AND substr(c.idempotencyKey,1,?)=?' : ''}`,
        [executionId, ...(modelCallKeyPrefix ? [modelCallKeyPrefix.length, modelCallKeyPrefix] : [])],
      );
      if (Number(stats.missingCanonical) > 0) throw new Error('JOURNAL_TRANSCRIPT_CANONICAL_UNAVAILABLE');
      const reference: JournalTranscriptReferencePart =
        owner.ownerKind === 'task'
          ? {
              type: 'journal-transcript-reference',
              version: 1,
              executionId,
              throughSequence: Number(stats.throughSequence),
              ownerKind: 'task',
              taskInputMessageId: owner.taskInputMessageId,
            }
          : {
              type: 'journal-transcript-reference',
              version: 1,
              executionId,
              throughSequence: Number(stats.throughSequence),
              ownerKind: owner.ownerKind,
            };
      const [last] = await this.db.query(
        `SELECT CASE WHEN length(CAST(b.modelCallId AS BLOB))<=256 THEN b.modelCallId END modelCallId FROM response_part_batch_entity b JOIN trace_event_entity e ON e.id=b.eventId AND e.traceId=b.executionId AND e.modelCallId=b.modelCallId JOIN execution_model_call_entity c ON c.id=b.modelCallId AND c.executionId=b.executionId WHERE b.executionId=? AND e.sequence<=? AND c.phase<>'compaction' ${modelCallKeyPrefix ? 'AND substr(c.idempotencyKey,1,?)=?' : ''} ORDER BY e.sequence DESC LIMIT 1`,
        [executionId, reference.throughSequence, ...(modelCallKeyPrefix ? [modelCallKeyPrefix.length, modelCallKeyPrefix] : [])],
      );
      if (Number(stats.parts) > 0 && !last?.modelCallId) throw new Error('JOURNAL_TRANSCRIPT_ANCHOR_MISSING');
      const anchor = last?.modelCallId ? { executionId, modelCallId: String(last.modelCallId) } : null;
      return { reference, stats, modelCallKeyPrefix, anchor };
    } finally {
      releaseMetadata();
    }
  }
  async capture(
    executionId: string,
    owner: JournalTranscriptOwner,
    adopt: (value: { reference: JournalTranscriptReferencePart; text: string; streamParts: StoredStreamPart[] }) => void,
  ) {
    const plan = await this.scope(executionId, owner);
    const retention = new StreamRunRetention();
    const narrative: StoredStreamPart[] = [];
    const inline: StoredStreamPart[] = [];
    const keepInline = Number(plan.stats.bytes) * 4 + Number(plan.stats.parts) * 256 <= 256 * 1024;
    try {
      await this.journal.visitCommittedConversationParts(
        executionId,
        (part) => {
          if (keepInline && !isEphemeralStreamPartType(part.type)) {
            retainTranscriptValue(retention, part);
            inline.push(part);
          }
          if (['text', 'text-delta'].includes(part.type)) {
            retainTranscriptValue(retention, part);
            narrative.push(part);
          }
        },
        {
          throughSequence: plan.reference.throughSequence,
          modelCallKeyPrefix: plan.modelCallKeyPrefix,
          canonical: true,
        },
      );
      let joinedBytes = 0;
      for (const part of narrative) joinedBytes += Buffer.byteLength(narrativePartText(part));
      if (joinedBytes * 4 + narrative.length * 16 + 256 > 8 * 1024 * 1024 - retention.snapshot().retainedBytes)
        throw new Error('JOURNAL_TRANSCRIPT_NARRATIVE_CAPACITY');
      const releaseJoined = reserveStreamBytes(runRetentionBudget, joinedBytes * 4 + narrative.length * 16 + 256);
      try {
        const text = narrative.map(narrativePartText).join('');
        const result = {
          reference: plan.reference,
          anchor: plan.anchor,
          text,
          streamParts: keepInline ? mergePersistableStreamParts(inline) : Number(plan.stats.parts) > 0 ? [plan.reference] : [],
          partCount: Number(plan.stats.parts),
          firstPartAt: plan.stats.firstPartAt,
          lastPartAt: plan.stats.lastPartAt,
        };
        adopt(result);
        return result;
      } finally {
        releaseJoined();
      }
    } finally {
      retention.clear();
    }
  }
  async materializeForContext(
    executionId: string,
    scope: JournalTranscriptOwner,
    owner: ContextSourceOwner,
    signal?: AbortSignal,
  ): Promise<StoredStreamPart[]> {
    const plan = await this.scope(executionId, scope);
    const rawBytes = Number(plan.stats.bytes);
    const rawParts = Number(plan.stats.parts);
    const fitsRawInventory = rawBytes <= 8 * 1024 * 1024 && rawParts <= 10_000;
    if (fitsRawInventory) {
      return owner.hydrate(
        async () => ({
          bytes: rawBytes,
          rows: rawParts,
        }),
        async () => {
          const parts: StoredStreamPart[] = [];
          await this.journal.visitCommittedConversationParts(
            executionId,
            (part) => {
              parts.push(part);
            },
            {
              throughSequence: plan.reference.throughSequence,
              modelCallKeyPrefix: plan.modelCallKeyPrefix,
              canonical: true,
            },
          );
          return parts;
        },
        signal,
      );
    }

    // Long-running thinking/streaming turns can emit >10k small per-token delta envelopes
    // (>8 MiB of raw JSON wrapper overhead for a few hundred KiB of actual text).
    // Stream-coalesce contiguous narrative deltas page-by-page, then reserve the true
    // coalesced footprint through ContextSourceOwner so memory accounting remains strict.
    const maxCoalescedReasoningChars = 128 * 1024;
    const maxCoalescedTextChars = 512 * 1024;
    const maxCoalescedPartBytes = 256 * 1024;
    const coalesced: StoredStreamPart[] = [];
    let totalBytes = 0;

    const appendCoalescedNarrative = (kind: 'text-delta' | 'reasoning-delta', delta: string) => {
      if (!delta) return;
      const limit = kind === 'reasoning-delta' ? maxCoalescedReasoningChars : maxCoalescedTextChars;
      const prev = coalesced.at(-1);
      if (prev && prev.type === kind) {
        const prevText = narrativePartText(prev);
        const combined = prevText + delta;
        const bounded = combined.length > limit ? combined.slice(-limit) : combined;
        totalBytes += Buffer.byteLength(bounded) - Buffer.byteLength(prevText);
        coalesced[coalesced.length - 1] = { type: kind, text: bounded } as StoredStreamPart;
        return;
      }
      const bounded = delta.length > limit ? delta.slice(-limit) : delta;
      const nextPart = { type: kind, text: bounded } as StoredStreamPart;
      totalBytes += Buffer.byteLength(JSON.stringify(nextPart));
      coalesced.push(nextPart);
    };

    await this.journal.visitCommittedConversationParts(
      executionId,
      (part) => {
        if (signal?.aborted || isEphemeralStreamPartType(part.type)) return;
        if (part.type === 'text-delta' || part.type === 'text') {
          appendCoalescedNarrative('text-delta', narrativePartText(part));
          return;
        }
        if (part.type === 'reasoning-delta' || part.type === 'reasoning') {
          appendCoalescedNarrative('reasoning-delta', narrativePartText(part));
          return;
        }
        const partBytes = Buffer.byteLength(JSON.stringify(part));
        if (partBytes <= maxCoalescedPartBytes && totalBytes + partBytes <= 6 * 1024 * 1024) {
          totalBytes += partBytes;
          coalesced.push(part);
        }
      },
      {
        throughSequence: plan.reference.throughSequence,
        modelCallKeyPrefix: plan.modelCallKeyPrefix,
        canonical: true,
      },
    );

    const compact = mergePersistableStreamParts(coalesced);
    const compactBytes = Buffer.byteLength(JSON.stringify(compact));
    return owner.hydrate(
      async () => ({
        bytes: compactBytes,
        rows: compact.length,
      }),
      async () => compact,
      signal,
    );
  }
}
