import { createHash, randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, type EntityManager, In, IsNull, Repository } from 'typeorm';
import { assertHistoryDiagnosticWriteAllowed } from '@/server/lilka/memories/domain/services/history-diagnostic-write-guard';
import { ContextCheckpointEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint.entity';
import { ContextCheckpointSourceEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint-source.entity';
import { ContextSnapshotEntity } from '@/server/lilka/messages/journal/domain/entities/context-snapshot.entity';
import { ContextSnapshotBodyEntity } from '@/server/lilka/messages/journal/domain/entities/context-snapshot-body.entity';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { mapResponsePartBatchSummary } from '@/server/lilka/messages/journal/domain/services/response-part-batch-summary.helper';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import { traceSourceReference } from '@/server/lilka/messages/journal/domain/services/trace-source-reference';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import {
  runSerializedManagerTransaction,
  runSerializedRepositoryWrite,
  runSerializedTransaction,
  serializeDataSourceWrite,
} from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { toolExecutionFailureCode } from '@/server/shared/helpers/tool-execution-outcome';
import { DiagnosticStorageQuotaError, isDiagnosticStorageQuotaError } from './diagnostic-storage-budget';

export type TraceStatus = ExecutionTraceEntity['status'];

export type AppendTraceEventInput = {
  type: string;
  spanId?: string | null;
  parentSpanId?: string | null;
  actorType?: string | null;
  actorId?: string | null;
  source?: string | null;
  sourceReference?: string | null;
  payload?: unknown;
  occurredAt?: Date;
  sourceOccurredAt?: Date | null;
  idempotencyKey?: string | null;
  modelCallId?: string | null;
  messageId?: string | null;
  attemptId?: string | null;
  stepId?: string | null;
  stepVisitId?: string | null;
  toolCallId?: string | null;
  checkpointId?: string | null;
  parentEventId?: string | null;
  status?: string | null;
};

@Injectable()
export class ExecutionTraceService {
  private readonly writeQueues = new Map<string, Promise<unknown>>();

  constructor(
    @InjectPinoLogger(ExecutionTraceService.name)
    private readonly logger: PinoLogger,
    @InjectRepository(ExecutionTraceEntity)
    private readonly traces: Repository<ExecutionTraceEntity>,
    @InjectRepository(TraceEventEntity)
    private readonly events: Repository<TraceEventEntity>,
    @InjectRepository(ContextSnapshotEntity)
    private readonly snapshots: Repository<ContextSnapshotEntity>,
    @InjectRepository(ContextCheckpointEntity)
    private readonly checkpoints: Repository<ContextCheckpointEntity>,
    @InjectRepository(TaskEntity)
    private readonly tasks: Repository<TaskEntity>,
    @InjectRepository(ProjectEntity)
    private readonly projects: Repository<ProjectEntity>,
    private readonly redaction: TraceRedactionService,
    @Optional()
    @InjectRepository(ContextSnapshotBodyEntity)
    private readonly snapshotBodies?: Repository<ContextSnapshotBodyEntity>,
    @Optional()
    private readonly dataSource?: DataSource,
  ) {}

  async startTask(taskId: string, executionAttemptId?: string): Promise<ExecutionTraceEntity | null> {
    const task = await this.tasks.findOne({ where: { id: taskId } });
    if (!task) return null;
    const owner = this.taskTraceOwner(task);
    if (!owner) return null;
    const current = task.debugTraceId ? await this.traces.findOne({ where: { id: task.debugTraceId, taskId, ...owner } }) : null;
    if (current?.status === 'running' && executionAttemptId && current.metadata?.executionAttemptId !== executionAttemptId) {
      if (this.dataSource) {
        await this.closeExecution(current.id, 'abandoned', { reason: 'superseded_by_new_attempt', executionAttemptId });
      } else {
        await runSerializedRepositoryWrite(this.traces, () => this.traces.update(current.id, { status: 'abandoned', completedAt: new Date() }));
      }
    }
    const trace =
      current?.status === 'running' && (!executionAttemptId || current.metadata?.executionAttemptId === executionAttemptId)
        ? current
        : await this.createTaskTrace(task, executionAttemptId);
    if (!trace) return null;
    await this.appendEvent(trace.id, {
      type: 'task.started',
      source: 'task',
      attemptId: executionAttemptId,
      payload: { taskId, agencyId: trace.agencyId, executionAttemptId: executionAttemptId ?? null },
    });
    return trace;
  }

  async appendTaskEvent(taskId: string, event: AppendTraceEventInput): Promise<TraceEventEntity | null> {
    const trace = await this.ensureTaskTrace(taskId);
    if (!trace) return null;
    return this.appendEvent(trace.id, event);
  }

  async ensureConversationTrace(input: {
    projectId: string | null;
    principalId?: string;
    conversationId: string;
    generationRunId?: string | null;
  }): Promise<ExecutionTraceEntity> {
    const owner = { projectId: input.projectId ?? IsNull(), ...(input.principalId ? { principalId: input.principalId } : {}) };
    if (input.generationRunId) {
      const provisional = await this.traces.findOne({
        where: { ...owner, generationRunId: input.generationRunId, conversationId: IsNull() },
      });
      if (provisional) {
        await runSerializedRepositoryWrite(this.traces, () => this.traces.update(provisional.id, { conversationId: input.conversationId }));
        provisional.conversationId = input.conversationId;
        return provisional;
      }
    }
    const existing = await this.traces.findOne({
      where: input.generationRunId
        ? { ...owner, conversationId: input.conversationId, generationRunId: input.generationRunId }
        : { ...owner, conversationId: input.conversationId, status: 'running' },
    });
    if (existing) return existing;
    if (input.generationRunId && input.principalId) {
      const unassigned = await this.traces.findOne({
        where: { projectId: input.projectId ?? IsNull(), principalId: IsNull(), conversationId: input.conversationId, generationRunId: input.generationRunId },
      });
      if (unassigned) {
        await runSerializedRepositoryWrite(this.traces, () => this.traces.update(unassigned.id, { principalId: input.principalId }));
        unassigned.principalId = input.principalId;
        return unassigned;
      }
    }
    try {
      return await this.withSqliteWriteRetry(() =>
        runSerializedRepositoryWrite(this.traces, () =>
          this.traces.save(
            this.traces.create({
              projectId: input.projectId,
              principalId: input.principalId ?? null,
              conversationId: input.conversationId,
              generationRunId: input.generationRunId ?? null,
              kind: 'conversation',
              status: 'running',
              schemaVersion: 2,
              lastEventSequence: 0,
              startedAt: new Date(),
            }),
          ),
        ),
      );
    } catch (error) {
      if (input.generationRunId) {
        const raced = await this.traces.findOne({
          where: { ...owner, conversationId: input.conversationId, generationRunId: input.generationRunId },
        });
        if (raced) return raced;
        if (input.principalId) {
          const racedUnassigned = await this.traces.findOne({
            where: {
              projectId: input.projectId ?? IsNull(),
              principalId: IsNull(),
              conversationId: input.conversationId,
              generationRunId: input.generationRunId,
            },
          });
          if (racedUnassigned) {
            await runSerializedRepositoryWrite(this.traces, () => this.traces.update(racedUnassigned.id, { principalId: input.principalId }));
            racedUnassigned.principalId = input.principalId;
            return racedUnassigned;
          }
        }
      }
      throw error;
    }
  }

  async captureTaskContext(
    taskId: string,
    input: { stepId?: string | null; spanId?: string | null; modelCallId?: string | null; context: unknown },
  ): Promise<ContextSnapshotEntity | null> {
    const trace = await this.ensureTaskTrace(taskId);
    if (!trace) return null;
    return this.captureContextSnapshot(trace, {
      taskId,
      stepId: input.stepId,
      spanId: input.spanId,
      modelCallId: input.modelCallId,
      context: input.context,
    });
  }

  async captureConversationContext(
    traceId: string,
    input: { spanId?: string | null; modelCallId?: string | null; context: unknown },
  ): Promise<ContextSnapshotEntity | null> {
    const trace = await this.traces.findOne({ where: { id: traceId, kind: 'conversation' } });
    if (!trace) return null;
    return this.captureContextSnapshot(trace, { spanId: input.spanId, modelCallId: input.modelCallId, context: input.context });
  }

  /**
   * Enriches an existing context snapshot with the exact HTTP JSON request payload
   * sent over the wire to the LLM provider for each SDK round-trip step, upgrading
   * `transportCaptureLevel` to `exact_transport`.
   */
  async attachProviderTransportRequest(
    traceId: string,
    input: { modelCallId?: string | null; stepIndex: number; requestBody: unknown; capturedAt?: string },
  ): Promise<boolean> {
    if (!traceId || input.requestBody === undefined || input.requestBody === null) return false;
    const where = input.modelCallId ? { traceId, modelCallId: input.modelCallId } : { traceId };
    const snapshot = await this.snapshots.findOne({ where, order: { createdAt: 'DESC' } });
    if (!snapshot) return false;

    const sanitizedBody = this.redaction.sanitizeExactRecord(input.requestBody);
    const compactedBody = this.compactSnapshotValue(sanitizedBody) ?? sanitizedBody;
    const bodyJson = JSON.stringify(compactedBody);
    const providerRequestDigest = createHash('sha256').update(bodyJson).digest('hex');

    let baseContext: Record<string, unknown> = {};
    if (snapshot.context && typeof snapshot.context === 'object' && !Array.isArray(snapshot.context)) {
      baseContext = { ...snapshot.context };
    } else if (snapshot.bodyDigest && this.snapshotBodies) {
      const storedBody = await this.snapshotBodies.findOne({ where: { digest: snapshot.bodyDigest } });
      if (storedBody?.content) {
        try {
          const parsed = JSON.parse(storedBody.content);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            baseContext = parsed as Record<string, unknown>;
          }
        } catch {
          baseContext = {};
        }
      }
    }

    const existingSteps = Array.isArray(baseContext.providerRequestSteps)
      ? (baseContext.providerRequestSteps as Array<{ stepIndex: number; capturedAt?: string; body: unknown }>).filter(
          (entry) => entry && typeof entry.stepIndex === 'number' && entry.stepIndex !== input.stepIndex,
        )
      : [];
    const nextSteps = [
      ...existingSteps,
      {
        stepIndex: input.stepIndex,
        capturedAt: input.capturedAt ?? new Date().toISOString(),
        body: compactedBody,
      },
    ].sort((a, b) => a.stepIndex - b.stepIndex);

    const nextContext: Record<string, unknown> = {
      ...baseContext,
      exactProviderRequest: nextSteps[0]?.body ?? compactedBody,
      providerRequestSteps: nextSteps,
    };

    const serialized = JSON.stringify(nextContext);
    const byteLength = Buffer.byteLength(serialized, 'utf8');
    const bodyDigest = byteLength > 128 * 1024 && this.snapshotBodies ? createHash('sha256').update(serialized).digest('hex') : null;
    const snapshotBodies = this.snapshotBodies;

    if (this.snapshots.manager) {
      await runSerializedManagerTransaction(this.snapshots.manager, async (manager) => {
        if (bodyDigest && snapshotBodies) {
          await manager.getRepository(ContextSnapshotBodyEntity).upsert({ digest: bodyDigest, byteLength, content: serialized }, ['digest']);
        }
        await manager.getRepository(ContextSnapshotEntity).update(snapshot.id, {
          transportCaptureLevel: 'exact_transport',
          providerRequestDigest,
          context: (bodyDigest ? null : nextContext) as never,
          bodyDigest,
          byteLength,
        });
      });
    } else {
      if (bodyDigest && snapshotBodies) {
        await snapshotBodies.upsert({ digest: bodyDigest, byteLength, content: serialized }, ['digest']);
      }
      await this.snapshots.update(snapshot.id, {
        transportCaptureLevel: 'exact_transport',
        providerRequestDigest,
        context: (bodyDigest ? null : nextContext) as never,
        bodyDigest,
        byteLength,
      });
    }
    return true;
  }

  private async captureContextSnapshot(
    trace: ExecutionTraceEntity,
    input: { taskId?: string | null; stepId?: string | null; spanId?: string | null; modelCallId?: string | null; context: unknown },
  ): Promise<ContextSnapshotEntity> {
    const sanitizedContext = this.redaction.sanitizeExactRecord(input.context);
    const context = this.compactSnapshotValue(sanitizedContext) ?? {};
    const serialized = JSON.stringify(context);
    const byteLength = Buffer.byteLength(serialized, 'utf8');
    const bodyDigest = byteLength > 128 * 1024 && this.snapshotBodies ? createHash('sha256').update(serialized).digest('hex') : null;
    const snapshotBodies = this.snapshotBodies;
    const snapshotInput = {
      traceId: trace.id,
      taskId: input.taskId ?? null,
      stepId: input.stepId ?? null,
      spanId: input.spanId ?? null,
      modelCallId: input.modelCallId ?? null,
      transportCaptureLevel: 'logical_only' as const,
      schemaVersion: 1,
      context: bodyDigest ? null : context,
      bodyDigest,
      byteLength,
    };
    const snapshot = this.snapshots.manager
      ? await runSerializedManagerTransaction(this.snapshots.manager, async (manager) => {
          if (input.taskId && this.tasks.manager) await assertHistoryDiagnosticWriteAllowed(manager, input.taskId);
          if (bodyDigest && snapshotBodies)
            await manager.getRepository(ContextSnapshotBodyEntity).upsert({ digest: bodyDigest, byteLength, content: serialized }, ['digest']);
          const snapshots = manager.getRepository(ContextSnapshotEntity);
          return snapshots.save(snapshots.create(snapshotInput));
        })
      : await (async () => {
          // Repository-only adapters used outside a DataSource cannot offer a DB transaction.
          if (bodyDigest && snapshotBodies) await snapshotBodies.upsert({ digest: bodyDigest, byteLength, content: serialized }, ['digest']);
          return this.snapshots.save(this.snapshots.create(snapshotInput));
        })();
    if (input.modelCallId && this.dataSource?.hasMetadata(ExecutionModelCallEntity)) {
      const modelCallId = input.modelCallId;
      const modelCalls = this.dataSource.manager.getRepository(ExecutionModelCallEntity);
      await runSerializedRepositoryWrite(modelCalls, () => modelCalls.update({ id: modelCallId, executionId: trace.id }, { requestSnapshotId: snapshot.id }));
    }
    await this.appendEvent(trace.id, {
      type: 'model.request',
      spanId: input.spanId,
      modelCallId: input.modelCallId,
      source: 'model',
      payload: { snapshotId: snapshot.id, taskId: input.taskId ?? null, stepId: input.stepId ?? null },
    });
    return snapshot;
  }

  private compactSnapshotValue(value: unknown): unknown | undefined {
    if (value === null || value === undefined) return undefined;
    if (typeof value === 'string') return value.trim() ? value : undefined;
    if (Array.isArray(value)) {
      const compacted = value.map((item) => this.compactSnapshotValue(item)).filter((item) => item !== undefined);
      return compacted.length ? compacted : undefined;
    }
    if (typeof value === 'object') {
      const compacted = Object.fromEntries(
        Object.entries(value).flatMap(([key, item]) => {
          const compactedItem = this.compactSnapshotValue(item);
          return compactedItem === undefined ? [] : [[key, compactedItem]];
        }),
      );
      return Object.keys(compacted).length ? compacted : undefined;
    }
    return value;
  }

  async recordGenerationParts(taskId: string, stepId: string | null | undefined, parts: unknown[]): Promise<void> {
    for (const [index, part] of parts.entries()) {
      await this.recordGenerationPart(taskId, stepId, part, traceSourceReference(part, index));
    }
    await this.appendTaskEvent(taskId, {
      type: 'model.response',
      source: 'model',
      sourceReference: `model.response:${stepId ?? 'unknown'}`,
      payload: { taskId, stepId: stepId ?? null, partCount: parts.length },
    });
  }

  async recordGenerationPart(
    taskId: string,
    stepId: string | null | undefined,
    part: unknown,
    sourceReference: string,
    modelAttempt?: { attempt: number; modelId: string; modelName: string; modelCallId?: string; parentSpanId?: string | null },
  ): Promise<void> {
    if (!part || typeof part !== 'object') return;
    const value = part as Record<string, unknown>;
    const partType = typeof value.type === 'string' ? value.type : 'unknown';
    if (partType === 'tool-call') {
      await this.appendTaskEvent(taskId, {
        type: 'tool.call.started',
        spanId: typeof value.toolCallId === 'string' ? value.toolCallId : undefined,
        parentSpanId: modelAttempt?.parentSpanId,
        source: 'tool',
        sourceReference,
        modelCallId: modelAttempt?.modelCallId ?? null,
        toolCallId: typeof value.toolCallId === 'string' ? value.toolCallId : null,
        stepId: stepId ?? null,
        payload: { taskId, stepId: stepId ?? null, toolName: value.toolName, input: value.input, modelAttempt },
      });
    } else if (partType === 'tool-result') {
      const errorCode = toolExecutionFailureCode(value.output ?? value.result);
      await this.appendTaskEvent(taskId, {
        type: errorCode ? 'tool.call.failed' : 'tool.call.completed',
        status: errorCode ? 'failed' : 'completed',
        spanId: typeof value.toolCallId === 'string' ? `${value.toolCallId}:result` : undefined,
        parentSpanId: typeof value.toolCallId === 'string' ? value.toolCallId : modelAttempt?.parentSpanId,
        source: 'tool',
        sourceReference,
        modelCallId: modelAttempt?.modelCallId ?? null,
        toolCallId: typeof value.toolCallId === 'string' ? value.toolCallId : null,
        stepId: stepId ?? null,
        payload: {
          taskId,
          stepId: stepId ?? null,
          toolName: value.toolName,
          output: value.output ?? value.result,
          ...(errorCode ? { errorCode } : {}),
          modelAttempt,
        },
      });
    } else if (partType === 'tool-error') {
      await this.appendTaskEvent(taskId, {
        type: 'tool.call.failed',
        spanId: typeof value.toolCallId === 'string' ? `${value.toolCallId}:error` : undefined,
        parentSpanId: typeof value.toolCallId === 'string' ? value.toolCallId : modelAttempt?.parentSpanId,
        source: 'tool',
        sourceReference,
        modelCallId: modelAttempt?.modelCallId ?? null,
        toolCallId: typeof value.toolCallId === 'string' ? value.toolCallId : null,
        stepId: stepId ?? null,
        payload: { taskId, stepId: stepId ?? null, toolName: value.toolName, error: value.error, modelAttempt },
      });
    } else if (partType === 'error' || partType === 'provider-fallback') {
      await this.appendTaskEvent(taskId, {
        type: partType === 'error' ? 'model.failed' : 'model.fallback',
        parentSpanId: modelAttempt?.parentSpanId,
        source: 'model',
        sourceReference,
        payload: { taskId, stepId: stepId ?? null, part: value, modelAttempt },
      });
    } else if (partType === 'context-compaction-started' || partType === 'context-compaction-completed' || partType === 'context-compaction-failed') {
      const eventType =
        partType === 'context-compaction-started'
          ? 'context.compaction.started'
          : partType === 'context-compaction-completed'
            ? 'context.compaction.completed'
            : 'context.compaction.failed';
      await this.appendTaskEvent(taskId, {
        type: eventType,
        parentSpanId: modelAttempt?.parentSpanId,
        source: 'system',
        sourceReference,
        stepId: stepId ?? null,
        payload: { taskId, stepId: stepId ?? null, ...value, modelAttempt },
      });
    }
  }

  async finishTask(taskId: string, status: TraceStatus, payload?: unknown): Promise<void> {
    const trace = await this.ensureTaskTrace(taskId);
    if (!trace) return;
    await this.appendEvent(trace.id, {
      type: `task.${status}`,
      source: 'task',
      payload: payload ?? { taskId, status },
    });
    await runSerializedRepositoryWrite(this.traces, () =>
      this.traces.update(trace.id, {
        status,
        completedAt: status === 'running' ? null : new Date(),
      }),
    );
  }

  async queryTrace(projectId: string, traceId: string) {
    const project = await this.projects.findOne({ where: { id: projectId } });
    if (!project) return null;
    const trace = await this.traces.findOne({ where: { id: traceId, projectId } });
    if (!trace) return null;
    const [events, storedSnapshots, checkpoints] = await Promise.all([
      this.events.find({ where: { traceId }, order: { sequence: 'ASC' } }),
      this.snapshots
        .createQueryBuilder('snapshot')
        .select([
          'snapshot.id',
          'snapshot.traceId',
          'snapshot.taskId',
          'snapshot.stepId',
          'snapshot.spanId',
          'snapshot.modelCallId',
          'snapshot.requestPreparedEventId',
          'snapshot.activeCheckpointId',
          'snapshot.logicalContextDigest',
          'snapshot.providerRequestDigest',
          'snapshot.transportCaptureLevel',
          'snapshot.schemaVersion',
          'snapshot.context',
          'snapshot.bodyDigest',
          'snapshot.byteLength',
          'snapshot.createdAt',
        ])
        .where('snapshot.traceId = :traceId', { traceId })
        .orderBy('snapshot.createdAt', 'ASC')
        .getMany(),
      this.checkpoints
        .createQueryBuilder('checkpoint')
        .select([
          'checkpoint.id',
          'checkpoint.ownerType',
          'checkpoint.ownerId',
          'checkpoint.version',
          'checkpoint.previousCheckpointId',
          'checkpoint.idempotencyKey',
          'checkpoint.reason',
          'checkpoint.status',
          'checkpoint.sourceReferences',
          'checkpoint.sourceStartReference',
          'checkpoint.sourceEndReference',
          'checkpoint.summary',
          'checkpoint.retainedSourceReferences',
          'checkpoint.tokensBefore',
          'checkpoint.summaryTokens',
          'checkpoint.retainedTokens',
          'checkpoint.tokensAfter',
          'checkpoint.modelMetadata',
          'checkpoint.policyVersion',
          'checkpoint.traceId',
          'checkpoint.contextSnapshotId',
          'checkpoint.traceEventId',
          'checkpoint.failure',
          'checkpoint.createdAt',
        ])
        .where('checkpoint.traceId = :traceId', { traceId })
        .orderBy('checkpoint.version', 'ASC')
        .addOrderBy('checkpoint.createdAt', 'ASC')
        .getMany(),
    ]);
    const bodyDigests = storedSnapshots.map((snapshot) => snapshot.bodyDigest).filter((digest): digest is string => Boolean(digest));
    const bodies = bodyDigests.length > 0 && this.snapshotBodies ? await this.snapshotBodies.findBy({ digest: In(bodyDigests) }) : [];
    const bodyByDigest = new Map(bodies.map((body) => [body.digest, body]));
    const snapshots = storedSnapshots.map((snapshot) => ({
      ...snapshot,
      context: snapshot.context ?? this.parseSnapshotBody(snapshot.bodyDigest ? bodyByDigest.get(snapshot.bodyDigest)?.content : undefined),
    }));
    const modelCallIds = [...new Set(events.map((event) => event.modelCallId).filter((id): id is string => Boolean(id)))];
    const storedBatches =
      this.dataSource && modelCallIds.length
        ? await this.dataSource.manager.getRepository(ResponsePartBatchEntity).find({
            where: { executionId: traceId, modelCallId: In(modelCallIds) },
            order: { partIndexStart: 'ASC' },
          })
        : [];
    const responsePartBatches = storedBatches.map((batch) => mapResponsePartBatchSummary(batch));
    return { trace, events, snapshots, checkpoints, responsePartBatches };
  }

  async listEvents(input: {
    projectId: string;
    executionId?: string;
    conversationId?: string;
    taskId?: string;
    afterSequence?: number;
    beforeSequence?: number;
    limit?: number;
    types?: string[];
    category?: string;
    modelCallId?: string;
    search?: string;
  }) {
    const trace = await this.resolveScopedTrace(input);
    if (!trace) return null;
    const limit = Math.min(Math.max(input.limit ?? 100, 1), 500);
    const query = this.events
      .createQueryBuilder('event')
      .where('event.traceId = :executionId', { executionId: trace.id })
      .andWhere(
        input.beforeSequence ? 'event.sequence < :beforeSequence' : 'event.sequence > :afterSequence',
        input.beforeSequence ? { beforeSequence: input.beforeSequence } : { afterSequence: input.afterSequence ?? 0 },
      )
      .orderBy('event.sequence', input.beforeSequence ? 'DESC' : 'ASC')
      .take(limit + 1);
    if (input.types?.length) query.andWhere('event.type IN (:...types)', { types: input.types });
    this.applyCategoryFilter(query, input.category);
    if (input.modelCallId) query.andWhere('event.modelCallId = :modelCallId', { modelCallId: input.modelCallId });
    if (input.search) {
      query.andWhere(
        "(LOWER(event.type) LIKE :search OR LOWER(COALESCE(event.source, '')) LIKE :search OR LOWER(COALESCE(event.actorId, '')) LIKE :search OR LOWER(COALESCE(event.toolCallId, '')) LIKE :search OR LOWER(COALESCE(event.payload, '')) LIKE :search)",
        { search: `%${input.search.toLowerCase()}%` },
      );
    }
    const rows = await query.getMany();
    const hasMore = rows.length > limit;
    const events = rows.slice(0, limit).sort((left, right) => left.sequence - right.sequence);
    const totalQuery = this.events.createQueryBuilder('event').where('event.traceId = :executionId', { executionId: trace.id });
    if (input.types?.length) totalQuery.andWhere('event.type IN (:...types)', { types: input.types });
    this.applyCategoryFilter(totalQuery, input.category);
    if (input.modelCallId) totalQuery.andWhere('event.modelCallId = :modelCallId', { modelCallId: input.modelCallId });
    if (input.search) {
      totalQuery.andWhere(
        "(LOWER(event.type) LIKE :search OR LOWER(COALESCE(event.source, '')) LIKE :search OR LOWER(COALESCE(event.actorId, '')) LIKE :search OR LOWER(COALESCE(event.toolCallId, '')) LIKE :search OR LOWER(COALESCE(event.payload, '')) LIKE :search)",
        { search: `%${input.search.toLowerCase()}%` },
      );
    }
    const totalCount = await totalQuery.getCount();
    const latestSequence = trace.lastEventSequence ?? 0;
    const firstSequence = events[0]?.sequence ?? null;
    const lastSequence = events.at(-1)?.sequence ?? null;
    const expectedFirst = input.beforeSequence ? Math.max(1, input.beforeSequence - events.length) : (input.afterSequence ?? 0) + 1;
    return {
      execution: trace,
      events,
      hasMore,
      nextAfterSequence: lastSequence ?? input.afterSequence ?? 0,
      totalCount,
      firstSequence,
      lastSequence,
      latestSequence,
      gapDetected: !input.search && !input.types?.length && !input.category && !input.modelCallId && firstSequence !== null && firstSequence !== expectedFirst,
      recoverySequence:
        !input.search && !input.types?.length && !input.category && !input.modelCallId && firstSequence !== null && firstSequence !== expectedFirst
          ? firstSequence
          : null,
      schemaVersion: 2,
    };
  }

  async listRuns(input: { projectId: string; conversationId?: string; taskId?: string; cursor?: string; limit?: number }) {
    const limit = Math.min(Math.max(input.limit ?? 50, 1), 100);
    const query = this.traces
      .createQueryBuilder('trace')
      .where('trace.projectId = :projectId', { projectId: input.projectId })
      .andWhere(input.taskId ? 'trace.taskId = :locatorId' : 'trace.conversationId = :locatorId', {
        locatorId: input.taskId ?? input.conversationId,
      })
      .orderBy('trace.createdAt', 'DESC')
      .addOrderBy('trace.id', 'DESC')
      .skip(Math.max(0, Number.parseInt(input.cursor ?? '0', 10) || 0))
      .take(limit + 1);
    const [totalCount, rows] = await Promise.all([
      this.traces.count({
        where: input.taskId ? { projectId: input.projectId, taskId: input.taskId } : { projectId: input.projectId, conversationId: input.conversationId },
      }),
      query.getMany(),
    ]);
    const hasMore = rows.length > limit;
    const runs = rows.slice(0, limit);
    const offset = Math.max(0, Number.parseInt(input.cursor ?? '0', 10) || 0);
    return { runs, nextCursor: hasMore ? String(offset + runs.length) : null, totalCount };
  }

  async getEventDetail(input: { projectId: string; executionId: string; eventId: string }) {
    const trace = await this.traces.findOne({ where: { id: input.executionId, projectId: input.projectId } });
    if (!trace || !this.dataSource) return null;
    const event = await this.events.findOne({ where: { id: input.eventId, traceId: trace.id } });
    if (!event) return null;
    const manager = this.dataSource.manager;
    const payload = event.payload as Record<string, unknown> | null;
    const partIndexStart = typeof payload?.partIndexStart === 'number' ? payload.partIndexStart : -1;
    const snapshotId = typeof payload?.snapshotId === 'string' ? payload.snapshotId : null;
    const [batch, modelCall, checkpoint, storedSnapshot] = await Promise.all([
      manager.getRepository(ResponsePartBatchEntity).findOne({
        where: [
          { eventId: event.id, executionId: trace.id },
          ...(event.modelCallId ? [{ modelCallId: event.modelCallId, executionId: trace.id, partIndexStart }] : []),
        ],
      }),
      event.modelCallId ? manager.getRepository(ExecutionModelCallEntity).findOne({ where: { id: event.modelCallId, executionId: trace.id } }) : null,
      event.checkpointId ? manager.getRepository(ContextCheckpointEntity).findOne({ where: { id: event.checkpointId, traceId: trace.id } }) : null,
      snapshotId ? manager.getRepository(ContextSnapshotEntity).findOne({ where: { id: snapshotId, traceId: trace.id } }) : null,
    ]);
    let body: unknown = null;
    if (batch?.body && !batch.purged) {
      try {
        body = JSON.parse(batch.body);
      } catch {
        body = batch.body;
      }
    }
    const snapshot = storedSnapshot ? await this.hydrateSnapshot(storedSnapshot) : null;
    return {
      event,
      responseBatch: batch
        ? {
            id: batch.id,
            partIndexStart: batch.partIndexStart,
            partIndexEnd: batch.partIndexEnd,
            partCount: batch.partCount,
            byteLength: batch.byteLength,
            digest: batch.digest,
            encoding: batch.encoding,
            schemaVersion: batch.schemaVersion,
            firstOccurredAt: batch.firstOccurredAt,
            lastOccurredAt: batch.lastOccurredAt,
            body,
            bodyState: batch.purged ? ('purged' as const) : batch.body ? ('available' as const) : ('unavailable' as const),
            purgedAt: batch.purgedAt ?? null,
            purgeReason: batch.purgeReason ?? null,
          }
        : null,
      modelCall: modelCall as unknown as Record<string, unknown> | null,
      checkpoint: checkpoint as unknown as Record<string, unknown> | null,
      snapshot: snapshot as unknown as Record<string, unknown> | null,
    };
  }

  async exportEvents(input: {
    projectId: string;
    executionId?: string;
    conversationId?: string;
    taskId?: string;
    types?: string[];
    category?: string;
    modelCallId?: string;
    search?: string;
    eventIds?: string[];
  }) {
    const trace = await this.resolveScopedTrace(input);
    if (!trace) return null;
    const page = await this.listEvents({ ...input, conversationId: undefined, taskId: undefined, executionId: trace.id, afterSequence: 0, limit: 500 });
    const selected = input.eventIds?.length
      ? await this.events.find({ where: { id: In(input.eventIds), traceId: trace.id }, order: { sequence: 'ASC' } })
      : (page?.events ?? []);
    const manager = this.dataSource?.manager;
    const modelCallIds = [...new Set(selected.map((event) => event.modelCallId).filter((id): id is string => Boolean(id)))];
    const checkpointIds = [...new Set(selected.map((event) => event.checkpointId).filter((id): id is string => Boolean(id)))];
    const snapshotIdsFromEvents = selected
      .map((event) => (event.payload as Record<string, unknown> | null)?.snapshotId)
      .filter((id): id is string => typeof id === 'string');
    const [modelCalls, batches, checkpoints, checkpointSources] = manager
      ? await Promise.all([
          modelCallIds.length ? manager.getRepository(ExecutionModelCallEntity).findBy({ id: In(modelCallIds), executionId: trace.id }) : [],
          modelCallIds.length ? manager.getRepository(ResponsePartBatchEntity).findBy({ modelCallId: In(modelCallIds), executionId: trace.id }) : [],
          checkpointIds.length && this.dataSource?.hasMetadata(ContextCheckpointEntity)
            ? manager.getRepository(ContextCheckpointEntity).findBy({ id: In(checkpointIds), traceId: trace.id })
            : [],
          checkpointIds.length && this.dataSource?.hasMetadata(ContextCheckpointSourceEntity)
            ? manager.getRepository(ContextCheckpointSourceEntity).findBy({ checkpointId: In(checkpointIds) })
            : [],
        ])
      : [[], [], [], []];
    const snapshotIds = [
      ...new Set([...snapshotIdsFromEvents, ...checkpoints.map((checkpoint) => checkpoint.contextSnapshotId).filter((id): id is string => Boolean(id))]),
    ];
    const storedSnapshots =
      manager && snapshotIds.length && this.dataSource?.hasMetadata(ContextSnapshotEntity)
        ? await manager.getRepository(ContextSnapshotEntity).findBy({ id: In(snapshotIds), traceId: trace.id })
        : [];
    const snapshots = await Promise.all(storedSnapshots.map((snapshot) => this.hydrateSnapshot(snapshot)));
    return {
      filename: `execution-${trace.id}.json`,
      contentType: 'application/json' as const,
      content: JSON.stringify(
        {
          schemaVersion: 2,
          exportedAt: new Date().toISOString(),
          execution: trace,
          manifest: {
            redacted: true,
            redactionPolicy: 'trace-redaction-v2',
            maxEvents: 500,
            filters: {
              types: input.types ?? [],
              category: input.category ?? null,
              modelCallId: input.modelCallId ?? null,
              search: input.search ?? null,
              eventIds: input.eventIds ?? [],
            },
            selectedCount: selected.length,
            totalMatching: page?.totalCount ?? 0,
            limited: !input.eventIds?.length && (page?.totalCount ?? 0) > 500,
            omittedCount: input.eventIds?.length ? 0 : Math.max(0, (page?.totalCount ?? 0) - selected.length),
          },
          events: selected,
          assemblyManifest: {
            executionId: trace.id,
            eventSequenceRange: selected.length ? [selected[0].sequence, selected.at(-1)?.sequence] : null,
            modelCalls,
            responseBatches: batches.map((batch) => ({
              ...batch,
              body: batch.purged ? null : this.parseJsonBody(batch.body),
              bodyIncluded: Boolean(batch.body && !batch.purged),
              bodyState: batch.purged ? 'purged' : batch.body ? 'available' : 'unavailable',
            })),
            checkpoints,
            checkpointSources,
            snapshots,
          },
        },
        null,
        2,
      ),
    };
  }

  private resolveScopedTrace(input: { projectId: string; executionId?: string; conversationId?: string; taskId?: string }) {
    if (input.executionId) return this.traces.findOne({ where: { id: input.executionId, projectId: input.projectId } });
    if (input.taskId) return this.traces.findOne({ where: { projectId: input.projectId, taskId: input.taskId }, order: { createdAt: 'DESC' } });
    if (input.conversationId) {
      return this.traces.findOne({ where: { projectId: input.projectId, conversationId: input.conversationId }, order: { createdAt: 'DESC' } });
    }
    return Promise.resolve(null);
  }

  private async hydrateSnapshot(snapshot: ContextSnapshotEntity): Promise<Record<string, unknown>> {
    if (snapshot.context || !snapshot.bodyDigest || !this.snapshotBodies) return snapshot as unknown as Record<string, unknown>;
    const body = await this.snapshotBodies.findOne({ where: { digest: snapshot.bodyDigest } });
    return { ...snapshot, context: this.parseSnapshotBody(body?.content) } as unknown as Record<string, unknown>;
  }

  private parseJsonBody(body?: string | null): unknown {
    if (!body) return null;
    try {
      return JSON.parse(body);
    } catch {
      return body;
    }
  }

  private applyCategoryFilter(query: ReturnType<Repository<TraceEventEntity>['createQueryBuilder']>, category?: string) {
    const clauses: Record<string, string> = {
      model: "event.type LIKE 'model.%'",
      reasoning: "(event.type LIKE 'reasoning.%' OR event.type LIKE 'response.reasoning%')",
      tool: "event.type LIKE 'tool.%'",
      message: "(event.type LIKE 'message.%' OR event.type LIKE 'response.text%')",
      compaction: "(event.type LIKE 'context.compact%' OR event.type LIKE 'checkpoint.%')",
      workflow: "(event.type LIKE 'task.%' OR event.type LIKE 'step.%')",
      error: "(event.type LIKE '%error%' OR event.type LIKE '%failed%')",
    };
    if (category === 'system') {
      query.andWhere(`NOT (${Object.values(clauses).join(' OR ')})`);
    } else if (category && clauses[category]) query.andWhere(clauses[category]);
  }

  async ensureTaskTrace(taskId: string): Promise<ExecutionTraceEntity | null> {
    const task = await this.tasks.findOne({ where: { id: taskId } });
    if (!task) return null;
    const owner = this.taskTraceOwner(task);
    if (!owner) return null;
    if (task.debugTraceId) {
      const existing = await this.traces.findOne({ where: { id: task.debugTraceId, taskId, ...owner } });
      if (existing) return existing;
    }

    const existing = await this.traces.findOne({ where: { ...owner, taskId }, order: { createdAt: 'DESC' } });
    if (existing) {
      if (task.debugTraceId !== existing.id) await runSerializedRepositoryWrite(this.tasks, () => this.tasks.update(taskId, { debugTraceId: existing.id }));
      return existing;
    }

    return this.createTaskTrace(task, undefined, true);
  }

  private async createTaskTrace(task: TaskEntity, executionAttemptId?: string, reuseExisting = false): Promise<ExecutionTraceEntity> {
    if (!task.projectId) {
      if (!this.taskTraceOwner(task) || !this.dataSource) throw new Error('Personal trace requires authorized curation ownership');
      return runSerializedManagerTransaction(this.traces.manager, async (manager) => {
        await assertHistoryDiagnosticWriteAllowed(manager, task.id);
        const current = await manager.getRepository(TaskEntity).findOneByOrFail({ id: task.id });
        if (!this.taskTraceOwner(current) || current.projectId) throw new Error('Personal trace ownership changed');
        // A concurrent callback may have published the trace after our initial
        // lookup. Resolve it again while holding the same write transaction.
        const traceRepository = manager.getRepository(ExecutionTraceEntity);
        const owner = { projectId: IsNull(), principalId: current.triggerExecution!.curation!.principalId, taskId: current.id };
        const linked = current.debugTraceId ? await traceRepository.findOne({ where: { ...owner, id: current.debugTraceId } }) : null;
        const existing = linked ?? (await traceRepository.findOne({ where: owner, order: { createdAt: 'DESC', id: 'DESC' } }));
        if (
          existing &&
          (reuseExisting || (existing.status === 'running' && (!executionAttemptId || existing.metadata?.executionAttemptId === executionAttemptId)))
        ) {
          if (current.debugTraceId !== existing.id) await manager.getRepository(TaskEntity).update(task.id, { debugTraceId: existing.id });
          return existing;
        }
        const trace = await manager.getRepository(ExecutionTraceEntity).save({
          projectId: null,
          principalId: current.triggerExecution!.curation!.principalId,
          agencyId: current.agencyId ?? null,
          taskId: current.id,
          taskStepId: current.stepId ?? null,
          status: 'running',
          schemaVersion: 2,
          startedAt: new Date(),
          metadata: executionAttemptId ? { executionAttemptId } : null,
        });
        await manager.getRepository(TaskEntity).update(task.id, { debugTraceId: trace.id });
        return trace;
      });
    }
    const trace = await runSerializedRepositoryWrite(this.traces, () =>
      this.traces.save(
        this.traces.create({
          projectId: task.projectId as string,
          agencyId: task.agencyId ?? null,
          taskId: task.id,
          taskStepId: task.stepId ?? null,
          status: 'running',
          schemaVersion: 2,
          startedAt: new Date(),
          metadata: executionAttemptId ? { executionAttemptId } : null,
        }),
      ),
    );
    await runSerializedRepositoryWrite(this.tasks, () => this.tasks.update(task.id, { debugTraceId: trace.id }));
    return trace;
  }

  private taskTraceOwner(task: TaskEntity) {
    if (task.projectId) return { projectId: task.projectId };
    const authority = task.triggerExecution?.curation;
    if (!authority || authority.target.type !== 'user' || authority.target.id !== authority.principalId || task.userProfileId !== authority.principalId)
      return null;
    return { projectId: IsNull(), principalId: authority.principalId };
  }

  async appendExecutionEvent(traceId: string, input: AppendTraceEventInput): Promise<TraceEventEntity> {
    return this.appendEvent(traceId, input);
  }

  /** Used by compound journal writes so projection and event share one commit. */
  async assertDiagnosticWriteWithManager(manager: EntityManager, traceId: string): Promise<void> {
    const trace = await manager.getRepository(ExecutionTraceEntity).findOneBy({ id: traceId });
    if (!trace) throw new Error('Execution trace no longer exists');
    if (trace.taskId && this.tasks.manager) await assertHistoryDiagnosticWriteAllowed(manager, trace.taskId);
  }

  async appendExecutionEventWithManager(manager: EntityManager, traceId: string, input: AppendTraceEventInput): Promise<TraceEventEntity> {
    const traceRepository = manager.getRepository(ExecutionTraceEntity);
    const eventRepository = manager.getRepository(TraceEventEntity);
    const trace = await traceRepository.findOne({ where: { id: traceId } });
    if (!trace) throw new Error(`Execution trace not found: ${traceId}`);
    if (trace.taskId && this.tasks.manager) await assertHistoryDiagnosticWriteAllowed(manager, trace.taskId);
    const idempotencyKey = input.idempotencyKey ?? input.sourceReference ?? null;
    if (idempotencyKey) {
      const existing = await eventRepository.findOne({ where: { traceId, idempotencyKey } });
      if (existing) return existing;
    }
    // A single logical stream part (e.g. an ACP tool call replayed across
    // `tool_call`/`tool_call_update`) can arrive multiple times under distinct
    // idempotency keys but the same sourceReference. Treat a repeated
    // (traceId, sourceReference) as idempotent to honor the UNIQUE constraint
    // instead of surfacing a SQLITE_CONSTRAINT failure to the caller.
    if (input.sourceReference && input.sourceReference !== idempotencyKey) {
      const existingBySource = await eventRepository.findOne({ where: { traceId, sourceReference: input.sourceReference } });
      if (existingBySource) return existingBySource;
    }
    const sequence = (trace.lastEventSequence ?? 0) + 1;
    const modelCallSequence = input.modelCallId
      ? ((await eventRepository.findOne({ where: { modelCallId: input.modelCallId }, order: { modelCallSequence: 'DESC' } }))?.modelCallSequence ?? 0) + 1
      : null;
    const redactedPayload = this.redaction.sanitizeWithMetadata(input.payload ?? {});
    const event = await eventRepository.save(
      eventRepository.create({
        traceId,
        sequence,
        type: input.type,
        spanId: input.spanId ?? randomUUID(),
        parentSpanId: input.parentSpanId ?? null,
        actorType: input.actorType ?? 'system',
        actorId: input.actorId ?? null,
        source: input.source ?? 'runtime',
        sourceReference: input.sourceReference ?? null,
        idempotencyKey,
        modelCallId: input.modelCallId ?? null,
        modelCallSequence,
        messageId: input.messageId ?? null,
        attemptId: input.attemptId ?? null,
        stepId: input.stepId ?? null,
        stepVisitId: input.stepVisitId ?? null,
        toolCallId: input.toolCallId ?? null,
        checkpointId: input.checkpointId ?? null,
        parentEventId: input.parentEventId ?? null,
        status: input.status ?? null,
        payloadVersion: 2,
        payload: redactedPayload.value,
        redactionMetadata: redactedPayload.metadata,
        occurredAt: input.occurredAt ?? new Date(),
        sourceOccurredAt: input.sourceOccurredAt ?? null,
        ingestedAt: new Date(),
      }),
    );
    await traceRepository.update(traceId, { lastEventSequence: sequence, schemaVersion: 2 });
    return event;
  }

  async closeExecution(traceId: string, status: Exclude<TraceStatus, 'running'>, payload?: unknown): Promise<void> {
    if (!this.dataSource) throw new Error('Execution close requires a transactional data source');
    await this.serialize(traceId, () =>
      this.withSerializedTransaction(async (manager) => {
        const repository = manager.getRepository(ExecutionTraceEntity);
        const trace = await repository.findOne({ where: { id: traceId } });
        if (!trace) throw new Error(`Execution trace not found: ${traceId}`);
        if (trace.status !== 'running') {
          if (trace.status !== status) throw new Error(`Execution ${traceId} is already terminal (${trace.status})`);
          return;
        }
        const completedAt = new Date();
        await repository.update(traceId, { status, completedAt });
        const terminalEvent: AppendTraceEventInput = {
          type: `execution.${status}`,
          source: 'runtime',
          status,
          occurredAt: completedAt,
          idempotencyKey: `execution:${traceId}:terminal`,
          payload,
        };
        try {
          await this.appendExecutionEventWithManager(manager, traceId, terminalEvent);
        } catch (error) {
          if (!isDiagnosticStorageQuotaError(error)) throw error;
          await this.appendExecutionEventWithManager(manager, traceId, { ...terminalEvent, payload: { diagnosticStorageOmitted: true, reason: 'quota' } });
        }
      }),
    );
  }

  private async appendEvent(traceId: string, input: AppendTraceEventInput): Promise<TraceEventEntity> {
    return this.serialize(traceId, async () => {
      const idempotencyKey = input.idempotencyKey ?? input.sourceReference ?? null;
      if (idempotencyKey && !this.dataSource) {
        const existing = await this.events.findOne({ where: { traceId, idempotencyKey } });
        if (existing) return existing;
      }
      const dataSource = this.dataSource;
      if (!dataSource) return this.appendEventWithRepositories(traceId, input, idempotencyKey);
      return this.withSerializedTransaction((manager) => this.appendExecutionEventWithManager(manager, traceId, input));
    });
  }

  private async appendEventWithRepositories(traceId: string, input: AppendTraceEventInput, idempotencyKey: string | null): Promise<TraceEventEntity> {
    const trace = await this.traces.findOne({ where: { id: traceId } });
    if (!trace) throw new Error(`Execution trace not found: ${traceId}`);
    // Mirror the transactional path: honor the UNIQUE(traceId, sourceReference)
    // constraint by treating a repeated sourceReference as idempotent.
    if (input.sourceReference && input.sourceReference !== idempotencyKey) {
      const existingBySource = await this.events.findOne({ where: { traceId, sourceReference: input.sourceReference } });
      if (existingBySource) return existingBySource;
    }
    const sequence = (trace.lastEventSequence ?? 0) + 1;
    const redactedPayload = this.redaction.sanitizeWithMetadata(input.payload ?? {});
    const event = await runSerializedRepositoryWrite(this.events, () =>
      this.events.save(
        this.events.create({
          traceId,
          sequence,
          type: input.type,
          spanId: input.spanId ?? randomUUID(),
          parentSpanId: input.parentSpanId ?? null,
          actorType: input.actorType ?? 'system',
          actorId: input.actorId ?? null,
          source: input.source ?? 'runtime',
          sourceReference: input.sourceReference ?? null,
          idempotencyKey,
          payloadVersion: 2,
          payload: redactedPayload.value,
          redactionMetadata: redactedPayload.metadata,
          occurredAt: input.occurredAt ?? new Date(),
          ingestedAt: new Date(),
        }),
      ),
    );
    await runSerializedRepositoryWrite(this.traces, () => this.traces.update(traceId, { lastEventSequence: sequence, schemaVersion: 2 }));
    return event;
  }

  private parseSnapshotBody(content: string | undefined): Record<string, unknown> {
    if (!content) return { unavailable: true, reason: 'Snapshot body is missing' };
    try {
      return JSON.parse(content) as Record<string, unknown>;
    } catch {
      return { unavailable: true, reason: 'Snapshot body is invalid' };
    }
  }

  private async serialize<T>(traceId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.writeQueues.get(traceId) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(operation);
    this.writeQueues.set(traceId, next);
    try {
      return await next;
    } catch (error) {
      this.logger.warn(`traceId="${traceId}" write failed: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    } finally {
      if (this.writeQueues.get(traceId) === next) this.writeQueues.delete(traceId);
    }
  }

  private async withSqliteWriteRetry<T>(operation: () => Promise<T>): Promise<T> {
    if (!this.dataSource) return operation();
    return serializeDataSourceWrite(this.dataSource, () => this.executeSqliteWriteWithRetry(operation));
  }

  /**
   * Runs a trace write inside a serialized transaction via
   * `runSerializedTransaction`, which registers the transaction manager on the
   * connection ownership token. This prevents a nested serialized write from
   * opening a SECOND `dataSource.transaction()` on SQLite's single connection
   * ("Transaction is not started yet" / "cannot start a transaction within a
   * transaction"). Requires an initialized transactional data source.
   */
  private async withSerializedTransaction<T>(operation: (manager: EntityManager) => Promise<T>): Promise<T> {
    if (!this.dataSource) throw new Error('Serialized transaction requires a transactional data source');
    const dataSource = this.dataSource;
    return this.executeSqliteWriteWithRetry(() => runSerializedTransaction(dataSource, operation));
  }

  private async executeSqliteWriteWithRetry<T>(operation: () => Promise<T>): Promise<T> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= 7; attempt += 1) {
      try {
        return await operation();
      } catch (error) {
        if (isDiagnosticStorageQuotaError(error)) throw new DiagnosticStorageQuotaError();
        lastError = error;
        if (!/SQLITE_BUSY|database is locked|UNIQUE constraint failed/i.test(error instanceof Error ? error.message : String(error)) || attempt === 7)
          throw error;
        await new Promise((resolve) => setTimeout(resolve, attempt * attempt * 5));
      }
    }
    throw lastError;
  }
}
