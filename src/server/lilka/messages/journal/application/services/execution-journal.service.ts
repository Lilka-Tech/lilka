import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, LessThanOrEqual, MoreThanOrEqual, type QueryDeepPartialEntity, Repository } from 'typeorm';
import { HistoryDiagnosticRevokedError } from '@/server/lilka/memories/domain/services/history-diagnostic-write-guard';
import { type AppendTraceEventInput, ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import { traceSourceReference } from '@/server/lilka/messages/journal/domain/services/trace-source-reference';
import { journalStreamBudget, replayStreamBudget, reserveStreamBytes } from '@/server/shared/helpers/http/stream-resource-budget';
import { jsonEncodingAllowance } from '@/server/shared/helpers/http/transport-owner';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { toolExecutionFailureCode } from '@/server/shared/helpers/tool-execution-outcome';
import type { DomainLanguageModelUsage } from '@/server/shared/types/message-generation.type';
import { DiagnosticStorageQuotaError, diagnosticStorageUsage, isDiagnosticStorageQuotaError } from './diagnostic-storage-budget';
import { DEFAULT_JOURNAL_PART_MAX_BYTES } from './journal-part-buffer';

export class JournalReplayCursorError extends Error {
  readonly code = 'INVALID_JOURNAL_REPLAY_CURSOR';
}

export type JournalPart = {
  partId?: string;
  partIndex: number;
  type: string;
  occurredAt: Date;
  payload: unknown;
  toolCallId?: string | null;
};

export type TaskJournalReplayEvent = {
  id: string;
  executionId: string;
  sequence: number;
  partIndex: number;
  cursor: { executionId: string; sequence: number; partIndex: number };
  taskId: string;
  stepId?: string | null;
  modelCallId: string;
  createdAt: string;
  payload: Record<string, unknown>;
};

export type TaskJournalReplayPage = {
  executionId: string | null;
  events: TaskJournalReplayEvent[];
  watermark: number;
  terminal: boolean;
  gap: boolean;
  recoverySequence?: number;
};

@Injectable()
export class ExecutionJournalService {
  private static readonly SQLITE_WRITE_ATTEMPTS = 7;
  constructor(
    @InjectRepository(ExecutionModelCallEntity)
    private readonly modelCalls: Repository<ExecutionModelCallEntity>,
    @InjectRepository(ResponsePartBatchEntity)
    readonly _batches: Repository<ResponsePartBatchEntity>,
    private readonly traces: ExecutionTraceService,
    private readonly redaction: TraceRedactionService,
    private readonly dataSource: DataSource,
  ) {}

  /** Bounded committed-only traversal across attempts, excluding compaction diagnostics. */
  async visitCommittedConversationParts(
    executionId: string,
    visit: (part: import('@/server/shared/types/message-generation.type').StoredStreamPart) => void | Promise<void>,
    options?: { throughSequence?: number; modelCallKeyPrefix?: string; canonical?: boolean },
  ): Promise<void> {
    if (options?.throughSequence !== undefined && (!Number.isSafeInteger(options.throughSequence) || options.throughSequence < 0))
      throw new JournalReplayCursorError('Invalid committed prefix watermark');
    if (options?.modelCallKeyPrefix !== undefined && (!options.modelCallKeyPrefix.length || options.modelCallKeyPrefix.length > 512))
      throw new JournalReplayCursorError('Invalid committed call family');
    const release = reserveStreamBytes(replayStreamBudget, 4 * DEFAULT_JOURNAL_PART_MAX_BYTES * 4 + 2048);
    try {
      let rowid = 0,
        sequence = 0;
      for (;;) {
        const rows = await this.dataSource.query(
          `SELECT b.rowid AS cursor,${options?.throughSequence !== undefined ? 'pinned_event.sequence' : '0'} AS eventSequence,b.modelCallId,b.partIndexStart,b.partIndexEnd,b.partCount,${options?.canonical ? 'b.canonicalDigest' : 'b.digest'} digest,b.purged,
        CASE WHEN ${options?.canonical ? 'b.canonicalByteLength' : 'b.byteLength'}<=${DEFAULT_JOURNAL_PART_MAX_BYTES} AND length(CAST(${options?.canonical ? 'b.canonicalBody' : 'b.body'} AS BLOB))<=${DEFAULT_JOURNAL_PART_MAX_BYTES} THEN ${options?.canonical ? 'b.canonicalBody' : 'b.body'} ELSE NULL END AS body,
          (SELECT prior.partIndexEnd FROM response_part_batch_entity prior ${options?.throughSequence !== undefined ? 'CROSS JOIN trace_event_entity pe ON pe.id=prior.eventId AND pe.traceId=prior.executionId AND pe.modelCallId=prior.modelCallId' : ''} WHERE prior.executionId=b.executionId AND prior.modelCallId=b.modelCallId AND prior.partIndexStart<b.partIndexStart AND prior.rowid<b.rowid ${options?.throughSequence !== undefined ? 'AND pe.sequence<pinned_event.sequence' : ''} ORDER BY prior.partIndexStart DESC LIMIT 1) previousEnd,
          EXISTS(SELECT 1 FROM response_part_batch_entity prior ${options?.throughSequence !== undefined ? 'CROSS JOIN trace_event_entity pe ON pe.id=prior.eventId AND pe.traceId=prior.executionId AND pe.modelCallId=prior.modelCallId' : ''} WHERE prior.executionId=b.executionId AND prior.modelCallId=b.modelCallId AND prior.partIndexStart=b.partIndexStart AND prior.rowid<b.rowid ${options?.throughSequence !== undefined ? 'AND pe.sequence<pinned_event.sequence' : ''} LIMIT 1) duplicateStart
        ${options?.throughSequence !== undefined ? 'FROM trace_event_entity pinned_event CROSS JOIN response_part_batch_entity b INDEXED BY IDX_response_part_batch_eventId ON b.eventId=pinned_event.id AND b.executionId=pinned_event.traceId AND b.modelCallId=pinned_event.modelCallId' : 'FROM response_part_batch_entity b NOT INDEXED'} CROSS JOIN execution_model_call_entity c ON c.id=b.modelCallId AND c.executionId=b.executionId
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
          if (batch.duplicateStart) throw new Error('COMMITTED_CONVERSATION_PREFIX_NONCONTIGUOUS');
          const parts = JSON.parse(batch.body);
          if (
            !Array.isArray(parts) ||
            !parts.length ||
            parts.length !== batch.partCount ||
            batch.partIndexStart !== (batch.previousEnd === null ? 0 : batch.previousEnd + 1) ||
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
            const consumed = visit({ ...part.payload, type: part.type });
            if (consumed) await consumed;
          }
          rowid = batch.cursor;
          sequence = batch.eventSequence;
        }
      }
    } finally {
      release();
    }
  }

  async storageDiagnostics() {
    try {
      const row = await diagnosticStorageUsage(this.dataSource.manager);
      return row
        ? {
            status: 'available' as const,
            logicalBytes: Number(row.usedBytes),
            logicalRows: Number(row.usedRows),
            maxLogicalBytes: Number(row.maxBytes),
            maxLogicalRows: Number(row.maxRows),
            physicalFileQuota: false as const,
          }
        : { status: 'unavailable' as const, reason: 'not-initialized' };
    } catch {
      return {
        status: 'unavailable' as const,
        reason: 'storage-counter-read-failed',
      };
    }
  }

  async startModelCall(input: {
    executionId: string;
    idempotencyKey: string;
    attemptId?: string | null;
    stepId?: string | null;
    stepVisitId?: string | null;
    phase?: ExecutionModelCallEntity['phase'];
    backendAttempt?: number;
    providerKind?: string | null;
    modelId?: string | null;
    credentialId?: string | null;
    activeCheckpointId?: string | null;
  }): Promise<ExecutionModelCallEntity> {
    return this.withSerializedTransaction(async (manager) => {
      await this.traces.assertDiagnosticWriteWithManager(manager, input.executionId);
      const repository = manager.getRepository(ExecutionModelCallEntity);
      const existing = await repository.findOne({
        where: {
          executionId: input.executionId,
          idempotencyKey: input.idempotencyKey,
        },
      });
      if (existing) return existing;
      const preparedAt = new Date();
      const call = await repository.save(
        repository.create({
          ...input,
          phase: input.phase ?? 'initial',
          backendAttempt: input.backendAttempt ?? 1,
          preparedAt,
          nextPartIndex: 0,
        }),
      );
      await this.traces.appendExecutionEventWithManager(manager, input.executionId, {
        type: 'model.request.prepared',
        modelCallId: call.id,
        attemptId: input.attemptId,
        stepId: input.stepId,
        stepVisitId: input.stepVisitId,
        idempotencyKey: `${input.idempotencyKey}:prepared`,
        occurredAt: preparedAt,
        source: 'model',
        status: 'prepared',
        payload: {
          providerKind: input.providerKind,
          modelId: input.modelId,
          activeCheckpointId: input.activeCheckpointId,
        },
      });
      return call;
    });
  }

  async markModelCallSent(modelCallId: string): Promise<void> {
    await this.withSerializedTransaction(async (manager) => {
      const repository = manager.getRepository(ExecutionModelCallEntity);
      const call = await repository.findOne({ where: { id: modelCallId } });
      if (!call) throw new Error(`Model call not found: ${modelCallId}`);
      await this.traces.assertDiagnosticWriteWithManager(manager, call.executionId);
      if (call.sentAt) return;
      const sentAt = new Date();
      await repository.update(modelCallId, { sentAt, status: 'sent' });
      await this.traces.appendExecutionEventWithManager(manager, call.executionId, {
        type: 'model.request.sent',
        modelCallId,
        attemptId: call.attemptId,
        stepId: call.stepId,
        stepVisitId: call.stepVisitId,
        source: 'model',
        status: 'sent',
        occurredAt: sentAt,
        idempotencyKey: `${call.idempotencyKey}:sent`,
      });
    });
  }

  async appendCriticalEvent(executionId: string, event: AppendTraceEventInput) {
    return this.traces.appendExecutionEvent(executionId, event);
  }

  async correlateMessage(modelCallId: string, messageId: string): Promise<void> {
    await this.withSerializedTransaction(async (manager) => {
      const call = await manager.getRepository(ExecutionModelCallEntity).findOneByOrFail({ id: modelCallId });
      await this.traces.assertDiagnosticWriteWithManager(manager, call.executionId);
      await manager.getRepository(ResponsePartBatchEntity).update({ modelCallId }, { messageId });
      await manager
        .getRepository(TraceEventEntity)
        .createQueryBuilder()
        .update()
        .set({ messageId })
        .where('modelCallId = :modelCallId AND messageId IS NULL', {
          modelCallId,
        })
        .execute();
    });
  }

  async getModelCall(modelCallId: string): Promise<ExecutionModelCallEntity> {
    const call = await this.modelCalls.findOne({ where: { id: modelCallId } });
    if (!call) throw new Error(`Model call not found: ${modelCallId}`);
    return call;
  }

  /**
   * Durable, task-scoped reader used by the live transport. The trace id is the
   * stream epoch and the trace-event sequence is its restart-safe watermark.
   * It intentionally reads the batches written by appendPartBatch instead of
   * persisting a second copy of live chunks.
   */
  async readTaskParts(input: {
    taskId?: string;
    generationRunId?: string;
    executionId?: string | null;
    afterSequence?: number;
    afterPartIndex?: number;
    limit?: number;
  }): Promise<TaskJournalReplayPage> {
    if (input.afterPartIndex !== undefined && (!input.executionId || !Number.isSafeInteger(input.afterSequence) || (input.afterSequence ?? 0) <= 0))
      throw new JournalReplayCursorError('Part cursor requires its durable epoch and sequence');
    const traceRepository = this.dataSource.getRepository(ExecutionTraceEntity);
    if (Boolean(input.taskId) === Boolean(input.generationRunId)) throw new JournalReplayCursorError('Exactly one task or generation run scope is required');
    const scope = input.generationRunId ? { generationRunId: input.generationRunId } : { taskId: input.taskId! };
    const latestTrace = await traceRepository.findOne({
      where: scope,
      order: { createdAt: 'DESC' },
    });
    const requestedTrace = input.executionId
      ? await traceRepository.findOne({
          where: { id: input.executionId, ...scope },
        })
      : null;
    if (input.executionId && !requestedTrace) throw new JournalReplayCursorError('Invalid journal replay epoch for task');
    const trace = !requestedTrace || (latestTrace && latestTrace.createdAt > requestedTrace.createdAt) ? latestTrace : requestedTrace;
    if (!trace)
      return {
        executionId: null,
        events: [],
        watermark: 0,
        terminal: false,
        gap: false,
      };

    const limit = Math.min(Math.max(input.limit ?? 4, 1), 4);
    const comparison = input.afterPartIndex === undefined ? '>' : '>=';
    const maxPageBytes = DEFAULT_JOURNAL_PART_MAX_BYTES;
    const rows = await this.dataSource
      .getRepository(ResponsePartBatchEntity)
      .createQueryBuilder('batch')
      .innerJoin(TraceEventEntity, 'event', 'event.id = batch.eventId')
      .select(['batch.id', 'batch.executionId', 'batch.modelCallId', 'batch.byteLength', 'batch.partIndexStart', 'batch.partIndexEnd'])
      .addSelect(
        `CASE WHEN batch.byteLength <= ${DEFAULT_JOURNAL_PART_MAX_BYTES} AND length(CAST(batch.body AS BLOB)) <= ${DEFAULT_JOURNAL_PART_MAX_BYTES} THEN batch.body ELSE NULL END`,
        'bounded_body',
      )
      .addSelect(['event.id', 'event.sequence', 'event.stepId', 'event.occurredAt'])
      .where('batch.executionId = :executionId', { executionId: trace.id })
      .andWhere('event.traceId = :executionId', { executionId: trace.id })
      .andWhere(`event.sequence ${comparison} :afterSequence`, {
        afterSequence: Math.max(0, input.afterSequence ?? 0),
      })
      .andWhere('batch.purged = :purged', { purged: false })
      .orderBy('event.sequence', 'ASC')
      .take(limit)
      .getRawAndEntities();

    const events: TaskJournalReplayEvent[] = [];
    let materializedBytes = 0;
    for (let index = 0; index < rows.entities.length; index += 1) {
      const batch = rows.entities[index];
      const raw = rows.raw[index] as Record<string, unknown>;
      const sequence = Number(raw.event_sequence);
      if (!Number.isSafeInteger(sequence)) throw new Error('Invalid journal sequence');
      if (batch.byteLength > DEFAULT_JOURNAL_PART_MAX_BYTES) throw new Error(`Journal replay oversized durable batch ${batch.id}; detail required`);
      if (sequence === input.afterSequence && input.afterPartIndex !== undefined && input.afterPartIndex > batch.partIndexEnd)
        throw new JournalReplayCursorError('Invalid journal replay part cursor');
      const body = raw.bounded_body;
      if (typeof body !== 'string') throw new Error(`Missing journal body ${batch.id}`);
      if (materializedBytes + batch.byteLength > maxPageBytes) break;
      materializedBytes += batch.byteLength;
      const parts = JSON.parse(body) as Array<{
        partId?: string;
        partIndex?: number;
        type?: string;
        occurredAt?: string;
        payload?: unknown;
      }>;
      for (const [index, part] of parts.entries()) {
        const partIndex = part.partIndex ?? batch.partIndexStart + index;
        if (sequence === input.afterSequence && input.afterPartIndex !== undefined && partIndex <= input.afterPartIndex) continue;
        if (!part.payload || typeof part.payload !== 'object') continue;
        events.push({
          id: part.partId ?? `${trace.id}:${sequence}:${partIndex}`,
          executionId: trace.id,
          sequence,
          partIndex,
          cursor: { executionId: trace.id, sequence, partIndex },
          taskId: input.taskId ?? trace.taskId ?? input.generationRunId!,
          stepId: typeof raw.event_stepId === 'string' ? raw.event_stepId : null,
          modelCallId: batch.modelCallId,
          createdAt: part.occurredAt ?? new Date(String(raw.event_occurredAt)).toISOString(),
          payload: {
            ...(part.payload as Record<string, unknown>),
            ...(part.type ? { type: part.type } : {}),
          },
        });
      }
    }
    const purgedAfterCursor = await this.dataSource
      .getRepository(ResponsePartBatchEntity)
      .createQueryBuilder('batch')
      .innerJoin(TraceEventEntity, 'event', 'event.id = batch.eventId')
      .where('batch.executionId = :executionId', { executionId: trace.id })
      .andWhere('event.traceId = :executionId', { executionId: trace.id })
      .andWhere(`event.sequence ${comparison} :afterSequence`, {
        afterSequence: Math.max(0, input.afterSequence ?? 0),
      })
      .andWhere('batch.purged = :purged', { purged: true })
      .getCount();
    const lastPurged = await this.dataSource
      .getRepository(ResponsePartBatchEntity)
      .createQueryBuilder('batch')
      .innerJoin(TraceEventEntity, 'event', 'event.id = batch.eventId')
      .select('MAX(event.sequence)', 'sequence')
      .where('batch.executionId = :executionId', { executionId: trace.id })
      .andWhere('event.traceId = :executionId', { executionId: trace.id })
      .andWhere('batch.purged = :purged', { purged: true })
      .getRawOne<{ sequence?: number | string | null }>();
    const lastPurgedSequence = Number(lastPurged?.sequence);
    return {
      executionId: trace.id,
      events,
      watermark: events.at(-1)?.sequence ?? Math.max(0, input.afterSequence ?? 0),
      terminal: trace.status !== 'running',
      gap: purgedAfterCursor > 0 || (input.afterSequence ?? 0) > trace.lastEventSequence,
      recoverySequence: Number.isSafeInteger(lastPurgedSequence) ? Math.max(0, lastPurgedSequence) : trace.lastEventSequence,
    };
  }

  async appendPartBatch(input: {
    executionId: string;
    modelCallId: string;
    messageId?: string | null;
    parts: JournalPart[];
  }): Promise<ResponsePartBatchEntity | null> {
    if (input.parts.length === 0) return null;
    // Reserve before sorting, sanitizing or encoding either representation.
    // A 256 KiB batch expands up to ~9x under formatCopies=4 plus object/key overhead.
    const releasePrepared = reserveStreamBytes(journalStreamBudget, jsonEncodingAllowance(input.parts, DEFAULT_JOURNAL_PART_MAX_BYTES * 12, 4));
    try {
      const ordered = [...input.parts].sort((a, b) => a.partIndex - b.partIndex);
      const canonicalBody = JSON.stringify(ordered);
      const canonicalByteLength = Buffer.byteLength(canonicalBody);
      if (canonicalByteLength > DEFAULT_JOURNAL_PART_MAX_BYTES) {
        throw new Error(`Response canonical batch exceeds ${DEFAULT_JOURNAL_PART_MAX_BYTES}-byte serialized limit`);
      }
      const canonicalDigest = createHash('sha256').update(canonicalBody).digest('hex');
      const sanitized = ordered.map((part) => ({
        ...part,
        occurredAt: part.occurredAt.toISOString(),
        payload: this.redaction.sanitizeRecord(part.payload),
      }));
      const body = JSON.stringify(sanitized);
      if (Buffer.byteLength(body) > DEFAULT_JOURNAL_PART_MAX_BYTES) {
        throw new Error(`Response batch exceeds ${DEFAULT_JOURNAL_PART_MAX_BYTES}-byte serialized limit`);
      }
      const digest = createHash('sha256').update(body).digest('hex');
      const start = ordered[0].partIndex;
      const end = ordered.at(-1)?.partIndex ?? start;
      if (ordered.some((part, index) => part.partIndex !== start + index)) throw new Error(`Response batch must be contiguous: ${start}..${end}`);
      if (new Set(ordered.map((part) => part.partId).filter(Boolean)).size !== ordered.filter((part) => part.partId).length)
        throw new Error('Response batch contains duplicate partId values');
      return await this.withSerializedTransaction(async (manager) => {
        const callRepository = manager.getRepository(ExecutionModelCallEntity);
        const batchRepository = manager.getRepository(ResponsePartBatchEntity);
        await this.traces.assertDiagnosticWriteWithManager(manager, input.executionId);
        const existing = await batchRepository.findOne({
          select: { id: true, digest: true, partIndexStart: true, partIndexEnd: true, partCount: true, byteLength: true, eventId: true },
          where: { modelCallId: input.modelCallId, partIndexStart: start, partIndexEnd: end },
        });
        if (existing) {
          const [privateMetadata] = await manager.query(
            'SELECT CASE WHEN length(CAST(canonicalDigest AS BLOB))<=64 THEN canonicalDigest END canonicalDigest,canonicalByteLength FROM response_part_batch_entity WHERE id=?',
            [existing.id],
          );
          if (privateMetadata?.canonicalDigest !== canonicalDigest || privateMetadata?.canonicalByteLength !== canonicalByteLength)
            throw new Error(`Conflicting canonical response batch for ${input.modelCallId}:${start}:${end}`);
          if (existing.digest !== digest) throw new Error(`Conflicting response batch digest for ${input.modelCallId}:${start}:${end}`);
          return existing;
        }
        const overlap = await batchRepository.findOne({
          where: [
            {
              modelCallId: input.modelCallId,
              partIndexStart: LessThanOrEqual(end),
              partIndexEnd: MoreThanOrEqual(start),
            },
          ],
        });
        if (overlap) throw new Error(`Response batch overlaps existing range ${overlap.partIndexStart}..${overlap.partIndexEnd}`);
        const call = await callRepository.findOne({
          where: { id: input.modelCallId },
        });
        if (!call || call.executionId !== input.executionId) throw new Error('Model call does not belong to execution');
        if (start !== call.nextPartIndex) throw new Error(`Response batch gap: expected ${call.nextPartIndex}, received ${start}`);
        const batch = await batchRepository.save(
          batchRepository.create({
            executionId: input.executionId,
            modelCallId: input.modelCallId,
            messageId: input.messageId ?? null,
            partIndexStart: start,
            partIndexEnd: end,
            partCount: ordered.length,
            byteLength: Buffer.byteLength(body),
            digest,
            body,
            canonicalBody,
            canonicalDigest,
            canonicalByteLength,
            firstOccurredAt: ordered[0].occurredAt,
            lastOccurredAt: ordered.at(-1)?.occurredAt ?? ordered[0].occurredAt,
          }),
        );
        const event = await this.traces.appendExecutionEventWithManager(manager, input.executionId, {
          type: 'response.part',
          modelCallId: input.modelCallId,
          attemptId: call.attemptId,
          stepId: call.stepId,
          stepVisitId: call.stepVisitId,
          messageId: input.messageId,
          source: 'model',
          idempotencyKey: `part-batch:${input.modelCallId}:${start}:${end}`,
          occurredAt: ordered[0].occurredAt,
          payload: {
            batchId: batch.id,
            partIndexStart: start,
            partIndexEnd: end,
            partCount: ordered.length,
            digest,
          },
        });
        await batchRepository.update(batch.id, { eventId: event.id });
        await callRepository.update(call.id, {
          nextPartIndex: end + 1,
          status: 'streaming',
          responseStartedAt: call.responseStartedAt ?? ordered[0].occurredAt,
          lastResponsePartAt: ordered.at(-1)?.occurredAt ?? ordered[0].occurredAt,
        });
        for (const part of ordered) {
          const payload = part.payload && typeof part.payload === 'object' ? (part.payload as Record<string, unknown>) : {};
          const failureCode = part.type === 'tool-result' ? toolExecutionFailureCode(payload.output ?? payload.result) : null;
          const toolType =
            part.type === 'tool-call'
              ? 'tool.call.started'
              : part.type === 'tool-result'
                ? failureCode
                  ? 'tool.call.failed'
                  : 'tool.call.completed'
                : part.type === 'tool-error'
                  ? 'tool.call.failed'
                  : null;
          if (toolType)
            await this.traces.appendExecutionEventWithManager(manager, input.executionId, {
              type: toolType,
              status: toolType === 'tool.call.failed' ? 'failed' : toolType === 'tool.call.completed' ? 'completed' : 'running',
              modelCallId: input.modelCallId,
              attemptId: call.attemptId,
              stepId: call.stepId,
              stepVisitId: call.stepVisitId,
              messageId: input.messageId,
              toolCallId: part.toolCallId,
              source: 'tool',
              // partIndex keeps the reference unique even when an ACP backend
              // replays the same toolCallId across tool_call/tool_call_update,
              // which would otherwise collide on UNIQUE(traceId, sourceReference).
              sourceReference: `${input.modelCallId}:${part.partIndex}:${traceSourceReference(part.payload, part.partIndex)}`,
              occurredAt: part.occurredAt,
              idempotencyKey: `part:${input.modelCallId}:${part.partIndex}:tool`,
              payload: part.payload,
            });
          const contextEventType =
            part.type === 'context-compaction-started'
              ? 'context.compaction.started'
              : part.type === 'context-compaction-completed'
                ? 'context.compaction.completed'
                : part.type === 'context-compaction-failed'
                  ? 'context.compaction.failed'
                  : null;
          if (contextEventType)
            await this.traces.appendExecutionEventWithManager(manager, input.executionId, {
              type: contextEventType,
              modelCallId: input.modelCallId,
              attemptId: call.attemptId,
              stepId: call.stepId,
              stepVisitId: call.stepVisitId,
              messageId: input.messageId,
              source: 'system',
              sourceReference: `${input.modelCallId}:${part.partIndex}:${traceSourceReference(part.payload, part.partIndex)}`,
              occurredAt: part.occurredAt,
              idempotencyKey: `part:${input.modelCallId}:${part.partIndex}:context-compaction`,
              payload: part.payload,
            });
        }
        // save() returns its input even for select:false columns. Never retain
        // private payloads in buffer summaries after the preparation owner ends.
        delete batch.canonicalBody;
        delete batch.canonicalDigest;
        delete batch.canonicalByteLength;
        return { ...batch, eventId: event.id };
      });
    } finally {
      releasePrepared();
    }
  }

  async recordStepUsage(modelCallId: string, usage: Record<string, unknown>): Promise<void> {
    if (!usage || Object.keys(usage).length === 0) return;
    await this.withSerializedTransaction(async (manager) => {
      const repository = manager.getRepository(ExecutionModelCallEntity);
      const call = await repository.findOne({ where: { id: modelCallId } });
      if (!call || TERMINAL_MODEL_CALL_STATUSES.has(call.status)) return;
      try {
        await this.traces.assertDiagnosticWriteWithManager(manager, call.executionId);
      } catch (error) {
        if (error instanceof HistoryDiagnosticRevokedError) return;
        throw error;
      }
      try {
        await repository.update(modelCallId, {
          usage,
        } as QueryDeepPartialEntity<ExecutionModelCallEntity>);
      } catch (error) {
        if (!isDiagnosticStorageQuotaError(error)) throw error;
      }
    });
  }

  async closeModelCall(modelCallId: string, status: 'completed' | 'failed' | 'cancelled' | 'abandoned' | 'compacted', payload?: unknown): Promise<void> {
    await this.withSerializedTransaction(async (manager) => {
      const repository = manager.getRepository(ExecutionModelCallEntity);
      const call = await repository.findOne({ where: { id: modelCallId } });
      if (!call) throw new Error(`Model call not found: ${modelCallId}`);
      try {
        await this.traces.assertDiagnosticWriteWithManager(manager, call.executionId);
      } catch (error) {
        if (!(error instanceof HistoryDiagnosticRevokedError)) throw error;
        const terminal = ['completed', 'failed', 'cancelled', 'abandoned', 'compacted'].includes(call.status);
        // Revocation forbids publishing the incoming payload, not retiring a
        // model lifecycle. Otherwise bootstrap recovery retries it forever.
        await repository.update(modelCallId, {
          usage: null,
          ...(!terminal ? { status: 'cancelled' as const, cancelledAt: new Date() } : {}),
        });
        return;
      }
      if (['completed', 'failed', 'cancelled', 'abandoned', 'compacted'].includes(call.status)) {
        if (call.status !== status) throw new Error(`Model call ${modelCallId} is already terminal (${call.status})`);
        return;
      }
      const at = new Date();
      const timestampField =
        status === 'completed' || status === 'compacted' || status === 'abandoned' ? 'completedAt' : status === 'failed' ? 'failedAt' : 'cancelledAt';
      const usage = extractModelCallUsage(payload);
      let storageOmitted = false;
      try {
        await repository.update(modelCallId, {
          status,
          [timestampField]: at,
          ...(usage ? { usage } : {}),
        } as QueryDeepPartialEntity<ExecutionModelCallEntity>);
      } catch (error) {
        if (!isDiagnosticStorageQuotaError(error)) throw error;
        storageOmitted = true;
        await repository.update(modelCallId, { status, [timestampField]: at });
      }
      const requestWasSent = Boolean(call.sentAt || call.responseStartedAt);
      const terminalEvent: AppendTraceEventInput = {
        type: requestWasSent ? `model.response.${status}` : `lilka.generation.preparation.${status}`,
        modelCallId,
        attemptId: call.attemptId,
        stepId: call.stepId,
        stepVisitId: call.stepVisitId,
        source: requestWasSent ? 'model' : 'system',
        status,
        occurredAt: at,
        idempotencyKey: `${call.idempotencyKey}:terminal`,
        payload: storageOmitted ? { diagnosticStorageOmitted: true, reason: 'quota' } : payload,
      };
      try {
        await this.traces.appendExecutionEventWithManager(manager, call.executionId, terminalEvent);
      } catch (error) {
        if (!isDiagnosticStorageQuotaError(error)) throw error;
        await this.traces.appendExecutionEventWithManager(manager, call.executionId, {
          ...terminalEvent,
          payload: { diagnosticStorageOmitted: true, reason: 'quota' },
        });
      }
    });
  }

  async recoverOpenLifecycles(cutoff: Date): Promise<number> {
    const open = await this.modelCalls
      .createQueryBuilder('call')
      .where("call.status IN ('prepared','sent','streaming')")
      .andWhere('call.updatedAt < :cutoff', { cutoff })
      .getMany();
    for (const call of open)
      await this.closeModelCall(call.id, 'abandoned', {
        synthetic: true,
        reason: 'process_restart_or_timeout',
        recoveryId: randomUUID(),
      });
    return open.length;
  }

  /** Purges large response bodies only; the immutable batch/event digest remains as a tombstone. */
  async purgeResponseBodies(input: { projectId: string; olderThan: Date; reason: string }): Promise<number> {
    return this.withSerializedTransaction(async (manager) => {
      const traces = await manager.getRepository(ExecutionTraceEntity).find({ where: { projectId: input.projectId } });
      const executionIds = traces.map((trace) => trace.id);
      if (!executionIds.length) return 0;
      const hasCanonicalMessages = (await manager.query("SELECT 1 present FROM sqlite_master WHERE type='table' AND name='message_entity' LIMIT 1")).length > 0;
      const candidates = await manager
        .getRepository(ResponsePartBatchEntity)
        .createQueryBuilder('batch')
        .where('batch.executionId IN (:...executionIds)', { executionIds })
        .andWhere('batch.createdAt < :olderThan', {
          olderThan: input.olderThan,
        })
        .andWhere('batch.purged = :purged', { purged: false })
        // A canonical message owns its transcript for its entire lifetime. This
        // includes the interval before optional message.executionId correlation.
        .andWhere(
          hasCanonicalMessages
            ? `NOT EXISTS (SELECT 1 FROM message_entity journal_pin
          JOIN execution_trace_entity pin_trace ON pin_trace.id=batch.executionId
          WHERE (journal_pin.conversationId=pin_trace.conversationId OR journal_pin.taskId=pin_trace.taskId)
          AND CASE WHEN json_valid(journal_pin.streamParts) THEN EXISTS
            (SELECT 1 FROM json_each(journal_pin.streamParts) ref
              WHERE json_extract(ref.value,'$.type')='journal-transcript-reference'
              AND json_extract(ref.value,'$.executionId')=batch.executionId) ELSE 0 END)`
            : '1=1',
        )
        .getMany();
      for (const batch of candidates) {
        const purgedAt = new Date();
        await manager.getRepository(ResponsePartBatchEntity).update(batch.id, {
          body: null,
          canonicalBody: null,
          purged: true,
          purgedAt,
          purgeReason: input.reason,
        });
        await this.traces.appendExecutionEventWithManager(manager, batch.executionId, {
          type: 'response.part.purged',
          modelCallId: batch.modelCallId,
          source: 'retention',
          occurredAt: purgedAt,
          idempotencyKey: `part-batch:${batch.id}:purged`,
          payload: {
            batchId: batch.id,
            digest: batch.digest,
            reason: input.reason,
            purgedAt: purgedAt.toISOString(),
            policy: 'project-age-threshold',
          },
        });
      }
      return candidates.length;
    });
  }

  /**
   * Runs a journal write inside a serialized transaction. Uses
   * `runSerializedTransaction` (not `dataSource.transaction()` directly) so the
   * transaction's EntityManager is registered on the connection's ownership
   * token. Any nested serialized write — including the trace-service writes this
   * journal invokes — then reuses that manager instead of opening a SECOND
   * transaction on SQLite's single connection, which previously surfaced as
   * "Transaction is not started yet, start transaction before committing or
   * rolling it back." while journaling a successful generation.
   */
  private async withSerializedTransaction<T>(operation: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.executeSqliteWriteWithRetry(() =>
      runSerializedTransaction(this.dataSource, operation, {
        waitForCapacity: true,
      }),
    );
  }

  private async executeSqliteWriteWithRetry<T>(operation: () => Promise<T>): Promise<T> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= ExecutionJournalService.SQLITE_WRITE_ATTEMPTS; attempt += 1) {
      try {
        return await operation();
      } catch (error) {
        lastError = error;
        const message = error instanceof Error ? error.message : String(error);
        const retryable = /SQLITE_BUSY|database is locked|UNIQUE constraint failed/i.test(message);
        if (isDiagnosticStorageQuotaError(error)) throw new DiagnosticStorageQuotaError();
        if (!retryable || attempt === ExecutionJournalService.SQLITE_WRITE_ATTEMPTS) throw error;
        await new Promise((resolve) => setTimeout(resolve, attempt * attempt * 5));
      }
    }
    throw lastError;
  }
}

const TERMINAL_MODEL_CALL_STATUSES = new Set(['completed', 'failed', 'cancelled', 'abandoned', 'compacted']);

const STEP_USAGE_FIELDS: ReadonlyArray<readonly [keyof DomainLanguageModelUsage, readonly string[]]> = [
  ['inputTokens', ['inputTokens', 'promptTokens', 'input_tokens', 'prompt_tokens']],
  ['outputTokens', ['outputTokens', 'completionTokens', 'output_tokens', 'completion_tokens']],
  ['totalTokens', ['totalTokens', 'total_tokens']],
  ['cachedInputTokens', ['cachedInputTokens', 'cached_input_tokens']],
  ['reasoningTokens', ['reasoningTokens', 'reasoning_tokens']],
];

function asPlainRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function readUsageNumber(record: Record<string, unknown>, keys: readonly string[]): number | undefined {
  for (const key of keys) {
    const candidate = record[key];
    if (isNonNegativeNumber(candidate)) return candidate;
  }
  return undefined;
}

function normalizeStepUsage(raw: unknown): DomainLanguageModelUsage | null {
  const record = asPlainRecord(raw);
  if (!record) return null;
  const normalized: Record<string, unknown> = { ...record };
  let found = false;
  for (const [targetKey, aliases] of STEP_USAGE_FIELDS) {
    const value = readUsageNumber(record, aliases);
    if (value === undefined) continue;
    normalized[targetKey] = value;
    found = true;
  }
  return found ? (normalized as DomainLanguageModelUsage) : null;
}

function hasPositiveTokenUsage(usage?: DomainLanguageModelUsage): boolean {
  if (!usage) return false;
  const total =
    (usage.inputTokens ?? 0) +
    (usage.outputTokens ?? 0) +
    (usage.totalTokens ?? 0) +
    (usage.promptTokens ?? 0) +
    (usage.completionTokens ?? 0) +
    (usage.cachedInputTokens ?? 0) +
    (usage.reasoningTokens ?? 0);
  return total > 0;
}

function withFirstStepInputTokens(usage: DomainLanguageModelUsage | undefined, firstStepInputTokens: number | undefined): Record<string, unknown> | undefined {
  if (!usage) return undefined;
  return firstStepInputTokens !== undefined ? { ...usage, firstStepInputTokens } : { ...usage };
}

/**
 * Tracks per-step token consumption during multi-step LLM streaming so both
 * completed and interrupted/timed-out model calls persist real usage and exact
 * Step-1 input token overhead.
 */
export class StepUsageAccumulator {
  private firstStepInputTokens?: number;
  private stepTotals?: DomainLanguageModelUsage;

  capture(chunk: { type: string; usage?: unknown }): void {
    if (chunk.type !== 'finish-step') return;
    const normalized = normalizeStepUsage(chunk.usage);
    if (!normalized) return;
    if (this.firstStepInputTokens === undefined && isNonNegativeNumber(normalized.inputTokens) && hasPositiveTokenUsage(normalized)) {
      this.firstStepInputTokens = normalized.inputTokens;
    }
    this.stepTotals = LanguageModelUsageHelper.add(this.stepTotals, normalized);
  }

  getFirstStepInputTokens(): number | undefined {
    return this.firstStepInputTokens;
  }

  getAccumulatedUsage(): DomainLanguageModelUsage | undefined {
    return hasPositiveTokenUsage(this.stepTotals) ? this.stepTotals : undefined;
  }

  buildIncrementalUsageSnapshot(): Record<string, unknown> | undefined {
    return withFirstStepInputTokens(this.getAccumulatedUsage(), this.firstStepInputTokens);
  }

  buildCompletedPayload(finishReason: string | undefined, finalUsage: DomainLanguageModelUsage | undefined): Record<string, unknown> {
    const resolvedUsage = finalUsage ?? this.getAccumulatedUsage();
    const enrichedUsage = withFirstStepInputTokens(resolvedUsage, this.firstStepInputTokens);
    return {
      finishReason,
      ...(enrichedUsage ? { usage: enrichedUsage } : {}),
      ...(this.firstStepInputTokens !== undefined ? { metadata: { firstStepInputTokens: this.firstStepInputTokens } } : {}),
    };
  }

  buildInterruptedPayload(error: unknown, backendAttempt?: number): Record<string, unknown> {
    const accumulated = this.getAccumulatedUsage();
    const enrichedUsage = withFirstStepInputTokens(accumulated, this.firstStepInputTokens);
    return {
      error,
      ...(backendAttempt !== undefined ? { backendAttempt } : {}),
      ...(enrichedUsage ? { usage: enrichedUsage } : {}),
      ...(this.firstStepInputTokens !== undefined ? { metadata: { firstStepInputTokens: this.firstStepInputTokens } } : {}),
    };
  }
}

function readFirstStepTokensFromPayload(record: Record<string, unknown>): number | undefined {
  if (isNonNegativeNumber(record.firstStepInputTokens)) return record.firstStepInputTokens;
  const meta = asPlainRecord(record.metadata);
  const value = meta?.firstStepInputTokens;
  return isNonNegativeNumber(value) ? value : undefined;
}

function mergeUsageWithFirstStep(usage: Record<string, unknown> | null, firstStepInputTokens: number | undefined): Record<string, unknown> | null {
  if (!usage) return firstStepInputTokens !== undefined ? { firstStepInputTokens } : null;
  if (firstStepInputTokens === undefined || isNonNegativeNumber(usage.firstStepInputTokens)) return usage;
  return { ...usage, firstStepInputTokens };
}

function extractModelCallUsage(payload: unknown): Record<string, unknown> | null {
  const record = asPlainRecord(payload);
  if (!record) return null;
  return mergeUsageWithFirstStep(asPlainRecord(record.usage), readFirstStepTokensFromPayload(record));
}
