import { toolExecutionFailureCode } from '@/server/shared/helpers/tool-execution-outcome';
import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, LessThanOrEqual, MoreThanOrEqual, type QueryDeepPartialEntity, Repository } from 'typeorm';
import { type AppendTraceEventInput, ExecutionTraceService } from '@/server/lilka/execution-traces/application/services/execution-trace.service';
import { ExecutionModelCallEntity } from '@/server/lilka/execution-traces/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/execution-traces/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/execution-traces/domain/entities/trace-event.entity';
import { TraceRedactionService } from '@/server/lilka/execution-traces/domain/services/trace-redaction.service';
import { traceSourceReference } from '@/server/lilka/execution-traces/domain/services/trace-source-reference';
import { HistoryDiagnosticRevokedError } from '@/server/lilka/memories/domain/services/history-diagnostic-write-guard';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export type JournalPart = { partId?: string; partIndex: number; type: string; occurredAt: Date; payload: unknown; toolCallId?: string | null };

export type TaskJournalReplayEvent = {
  id: string;
  executionId: string;
  sequence: number;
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
    @InjectRepository(ExecutionModelCallEntity) private readonly modelCalls: Repository<ExecutionModelCallEntity>,
    @InjectRepository(ResponsePartBatchEntity) readonly _batches: Repository<ResponsePartBatchEntity>,
    private readonly traces: ExecutionTraceService,
    private readonly redaction: TraceRedactionService,
    private readonly dataSource: DataSource,
  ) {}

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
    activeCheckpointId?: string | null;
  }): Promise<ExecutionModelCallEntity> {
    return this.withSerializedTransaction(async (manager) => {
      await this.traces.assertDiagnosticWriteWithManager(manager, input.executionId);
      const repository = manager.getRepository(ExecutionModelCallEntity);
      const existing = await repository.findOne({ where: { executionId: input.executionId, idempotencyKey: input.idempotencyKey } });
      if (existing) return existing;
      const preparedAt = new Date();
      const call = await repository.save(
        repository.create({ ...input, phase: input.phase ?? 'initial', backendAttempt: input.backendAttempt ?? 1, preparedAt, nextPartIndex: 0 }),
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
        payload: { providerKind: input.providerKind, modelId: input.modelId, activeCheckpointId: input.activeCheckpointId },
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
        .where('modelCallId = :modelCallId AND messageId IS NULL', { modelCallId })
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
  async readTaskParts(input: { taskId: string; executionId?: string | null; afterSequence?: number; limit?: number }): Promise<TaskJournalReplayPage> {
    const traceRepository = this.dataSource.getRepository(ExecutionTraceEntity);
    const latestTrace = await traceRepository.findOne({ where: { taskId: input.taskId }, order: { createdAt: 'DESC' } });
    const requestedTrace = input.executionId ? await traceRepository.findOne({ where: { id: input.executionId, taskId: input.taskId } }) : null;
    const trace = !requestedTrace || (latestTrace && latestTrace.createdAt > requestedTrace.createdAt) ? latestTrace : requestedTrace;
    if (!trace) return { executionId: null, events: [], watermark: 0, terminal: false, gap: false };

    const limit = Math.min(Math.max(input.limit ?? 100, 1), 250);
    const maxPageBytes = 256 * 1024;
    const rows = await this.dataSource
      .getRepository(ResponsePartBatchEntity)
      .createQueryBuilder('batch')
      .innerJoin(TraceEventEntity, 'event', 'event.id = batch.eventId')
      .addSelect(['event.id', 'event.sequence', 'event.stepId', 'event.occurredAt'])
      .where('batch.executionId = :executionId', { executionId: trace.id })
      .andWhere('event.sequence > :afterSequence', { afterSequence: Math.max(0, input.afterSequence ?? 0) })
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
      if (!Number.isSafeInteger(sequence) || !batch.body) continue;
      if (batch.byteLength > maxPageBytes) {
        const payload = { type: 'stream-event', eventType: 'oversized-batch-omitted', originalBytes: batch.byteLength };
        events.push({
          id: `${trace.id}:${sequence}:oversized`,
          executionId: trace.id,
          sequence,
          taskId: input.taskId,
          stepId: typeof raw.event_stepId === 'string' ? raw.event_stepId : null,
          modelCallId: batch.modelCallId,
          createdAt: new Date(String(raw.event_occurredAt)).toISOString(),
          payload,
        });
        materializedBytes += Buffer.byteLength(JSON.stringify(payload));
        break;
      }
      if (materializedBytes + batch.byteLength > maxPageBytes) break;
      materializedBytes += batch.byteLength;
      const parts = JSON.parse(batch.body) as Array<{ partId?: string; type?: string; occurredAt?: string; payload?: unknown }>;
      for (const part of parts) {
        if (!part.payload || typeof part.payload !== 'object') continue;
        events.push({
          id: part.partId ?? `${trace.id}:${sequence}:${events.length}`,
          executionId: trace.id,
          sequence,
          taskId: input.taskId,
          stepId: typeof raw.event_stepId === 'string' ? raw.event_stepId : null,
          modelCallId: batch.modelCallId,
          createdAt: part.occurredAt ?? new Date(String(raw.event_occurredAt)).toISOString(),
          payload: { ...(part.payload as Record<string, unknown>), ...(part.type ? { type: part.type } : {}) },
        });
      }
    }
    const purgedAfterCursor = await this.dataSource
      .getRepository(ResponsePartBatchEntity)
      .createQueryBuilder('batch')
      .innerJoin(TraceEventEntity, 'event', 'event.id = batch.eventId')
      .where('batch.executionId = :executionId', { executionId: trace.id })
      .andWhere('event.sequence > :afterSequence', { afterSequence: Math.max(0, input.afterSequence ?? 0) })
      .andWhere('batch.purged = :purged', { purged: true })
      .getCount();
    const lastPurged = await this.dataSource
      .getRepository(ResponsePartBatchEntity)
      .createQueryBuilder('batch')
      .innerJoin(TraceEventEntity, 'event', 'event.id = batch.eventId')
      .select('MAX(event.sequence)', 'sequence')
      .where('batch.executionId = :executionId', { executionId: trace.id })
      .andWhere('batch.purged = :purged', { purged: true })
      .getRawOne<{ sequence?: number | string | null }>();
    const lastPurgedSequence = Number(lastPurged?.sequence);
    return {
      executionId: trace.id,
      events,
      watermark: events.at(-1)?.sequence ?? Math.max(0, input.afterSequence ?? 0),
      terminal: trace.status !== 'running',
      gap: purgedAfterCursor > 0,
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
    const ordered = [...input.parts].sort((a, b) => a.partIndex - b.partIndex);
    const sanitized = ordered.map((part) => ({ ...part, occurredAt: part.occurredAt.toISOString(), payload: this.redaction.sanitizeRecord(part.payload) }));
    const body = JSON.stringify(sanitized);
    if (Buffer.byteLength(body) > 64 * 1024) throw new Error('Response batch exceeds 65536-byte serialized limit');
    const digest = createHash('sha256').update(body).digest('hex');
    const start = ordered[0].partIndex;
    const end = ordered.at(-1)?.partIndex ?? start;
    if (ordered.some((part, index) => part.partIndex !== start + index)) throw new Error(`Response batch must be contiguous: ${start}..${end}`);
    if (new Set(ordered.map((part) => part.partId).filter(Boolean)).size !== ordered.filter((part) => part.partId).length)
      throw new Error('Response batch contains duplicate partId values');
    return this.withSerializedTransaction(async (manager) => {
      const callRepository = manager.getRepository(ExecutionModelCallEntity);
      const batchRepository = manager.getRepository(ResponsePartBatchEntity);
      await this.traces.assertDiagnosticWriteWithManager(manager, input.executionId);
      const existing = await batchRepository.findOne({ where: { modelCallId: input.modelCallId, partIndexStart: start, partIndexEnd: end } });
      if (existing) {
        if (existing.digest !== digest) throw new Error(`Conflicting response batch digest for ${input.modelCallId}:${start}:${end}`);
        return existing;
      }
      const overlap = await batchRepository.findOne({
        where: [{ modelCallId: input.modelCallId, partIndexStart: LessThanOrEqual(end), partIndexEnd: MoreThanOrEqual(start) }],
      });
      if (overlap) throw new Error(`Response batch overlaps existing range ${overlap.partIndexStart}..${overlap.partIndexEnd}`);
      const call = await callRepository.findOne({ where: { id: input.modelCallId } });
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
        payload: { batchId: batch.id, partIndexStart: start, partIndexEnd: end, partCount: ordered.length, digest },
      });
      await batchRepository.update(batch.id, { eventId: event.id });
      await callRepository.update(call.id, {
        nextPartIndex: end + 1,
        status: 'streaming',
        responseStartedAt: call.responseStartedAt ?? ordered[0].occurredAt,
        lastResponsePartAt: ordered.at(-1)?.occurredAt ?? ordered[0].occurredAt,
      });
      for (const part of ordered) {
        const payload = part.payload && typeof part.payload === 'object' ? part.payload as Record<string, unknown> : {};
        const failureCode = part.type === 'tool-result' ? toolExecutionFailureCode(payload.output ?? payload.result) : null;
        const toolType =
          part.type === 'tool-call'
            ? 'tool.call.started'
            : part.type === 'tool-result'
              ? failureCode ? 'tool.call.failed' : 'tool.call.completed'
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
      return { ...batch, eventId: event.id };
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
        await repository.update(modelCallId, { usage: null, ...(!terminal ? { status: 'cancelled' as const, cancelledAt: new Date() } : {}) });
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
      await repository.update(modelCallId, { status, [timestampField]: at, ...(usage ? { usage } : {}) } as QueryDeepPartialEntity<ExecutionModelCallEntity>);
      const requestWasSent = Boolean(call.sentAt || call.responseStartedAt);
      await this.traces.appendExecutionEventWithManager(manager, call.executionId, {
        type: requestWasSent ? `model.response.${status}` : `lilka.generation.preparation.${status}`,
        modelCallId,
        attemptId: call.attemptId,
        stepId: call.stepId,
        stepVisitId: call.stepVisitId,
        source: requestWasSent ? 'model' : 'system',
        status,
        occurredAt: at,
        idempotencyKey: `${call.idempotencyKey}:terminal`,
        payload,
      });
    });
  }

  async recoverOpenLifecycles(cutoff: Date): Promise<number> {
    const open = await this.modelCalls
      .createQueryBuilder('call')
      .where("call.status IN ('prepared','sent','streaming')")
      .andWhere('call.updatedAt < :cutoff', { cutoff })
      .getMany();
    for (const call of open)
      await this.closeModelCall(call.id, 'abandoned', { synthetic: true, reason: 'process_restart_or_timeout', recoveryId: randomUUID() });
    return open.length;
  }

  /** Purges large response bodies only; the immutable batch/event digest remains as a tombstone. */
  async purgeResponseBodies(input: { projectId: string; olderThan: Date; reason: string }): Promise<number> {
    return this.withSerializedTransaction(async (manager) => {
      const traces = await manager.getRepository(ExecutionTraceEntity).find({ where: { projectId: input.projectId } });
      const executionIds = traces.map((trace) => trace.id);
      if (!executionIds.length) return 0;
      const candidates = await manager
        .getRepository(ResponsePartBatchEntity)
        .createQueryBuilder('batch')
        .where('batch.executionId IN (:...executionIds)', { executionIds })
        .andWhere('batch.createdAt < :olderThan', { olderThan: input.olderThan })
        .andWhere('batch.purged = :purged', { purged: false })
        .getMany();
      for (const batch of candidates) {
        const purgedAt = new Date();
        await manager.getRepository(ResponsePartBatchEntity).update(batch.id, { body: null, purged: true, purgedAt, purgeReason: input.reason });
        await this.traces.appendExecutionEventWithManager(manager, batch.executionId, {
          type: 'response.part.purged',
          modelCallId: batch.modelCallId,
          source: 'retention',
          occurredAt: purgedAt,
          idempotencyKey: `part-batch:${batch.id}:purged`,
          payload: { batchId: batch.id, digest: batch.digest, reason: input.reason, purgedAt: purgedAt.toISOString(), policy: 'project-age-threshold' },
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
    return this.executeSqliteWriteWithRetry(() => runSerializedTransaction(this.dataSource, operation));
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
        if (!retryable || attempt === ExecutionJournalService.SQLITE_WRITE_ATTEMPTS) throw error;
        await new Promise((resolve) => setTimeout(resolve, attempt * attempt * 5));
      }
    }
    throw lastError;
  }
}

function extractModelCallUsage(payload: unknown): Record<string, unknown> | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const usage = (payload as Record<string, unknown>).usage;
  return usage && typeof usage === 'object' && !Array.isArray(usage) ? (usage as Record<string, unknown>) : null;
}
