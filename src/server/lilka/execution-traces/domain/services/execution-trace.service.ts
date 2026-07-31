import { createHash, randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { In, Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ContextCheckpointEntity } from '../entities/context-checkpoint.entity';
import { ContextSnapshotEntity } from '../entities/context-snapshot.entity';
import { ContextSnapshotBodyEntity } from '../entities/context-snapshot-body.entity';
import { ExecutionTraceEntity } from '../entities/execution-trace.entity';
import { TraceEventEntity } from '../entities/trace-event.entity';
import { TraceRedactionService } from './trace-redaction.service';
import { traceSourceReference } from './trace-source-reference';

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
  ) {}

  async startTask(taskId: string): Promise<ExecutionTraceEntity | null> {
    const task = await this.tasks.findOne({ where: { id: taskId } });
    if (!task?.projectId) return null;
    const current = task.debugTraceId ? await this.traces.findOne({ where: { id: task.debugTraceId, projectId: task.projectId } }) : null;
    const trace = current?.status === 'running' ? current : await this.createTaskTrace(task);
    if (!trace) return null;
    await this.appendEvent(trace.id, {
      type: 'task.started',
      source: 'task',
      payload: { taskId, agencyId: trace.agencyId },
    });
    return trace;
  }

  async appendTaskEvent(taskId: string, event: AppendTraceEventInput): Promise<TraceEventEntity | null> {
    const trace = await this.ensureTaskTrace(taskId);
    if (!trace) return null;
    return this.appendEvent(trace.id, event);
  }

  async captureTaskContext(taskId: string, input: { stepId?: string | null; spanId?: string | null; context: unknown }): Promise<ContextSnapshotEntity | null> {
    const trace = await this.ensureTaskTrace(taskId);
    if (!trace) return null;
    const context = this.redaction.sanitizeExactRecord(input.context);
    const serialized = JSON.stringify(context);
    const byteLength = Buffer.byteLength(serialized, 'utf8');
    const bodyDigest = byteLength > 128 * 1024 && this.snapshotBodies ? createHash('sha256').update(serialized).digest('hex') : null;
    if (bodyDigest) {
      await this.snapshotBodies?.upsert({ digest: bodyDigest, byteLength, content: serialized }, ['digest']);
    }
    const snapshot = await this.snapshots.save(
      this.snapshots.create({
        traceId: trace.id,
        taskId,
        stepId: input.stepId ?? null,
        spanId: input.spanId ?? null,
        schemaVersion: 1,
        context: bodyDigest ? null : context,
        bodyDigest,
        byteLength,
      }),
    );
    await this.appendEvent(trace.id, {
      type: 'model.request',
      spanId: input.spanId,
      source: 'model',
      payload: { snapshotId: snapshot.id, taskId, stepId: input.stepId ?? null },
    });
    return snapshot;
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
    modelAttempt?: { attempt: number; modelId: string; modelName: string; parentSpanId?: string | null },
  ): Promise<void> {
    if (!part || typeof part !== 'object') return;
    const value = part as Record<string, unknown>;
    const partType = typeof value.type === 'string' ? value.type : 'unknown';
    if (partType === 'tool-call') {
      await this.appendTaskEvent(taskId, {
        type: 'tool.call',
        spanId: typeof value.toolCallId === 'string' ? value.toolCallId : undefined,
        parentSpanId: modelAttempt?.parentSpanId,
        source: 'tool',
        sourceReference,
        payload: { taskId, stepId: stepId ?? null, toolName: value.toolName, input: value.input, modelAttempt },
      });
    } else if (partType === 'tool-result') {
      await this.appendTaskEvent(taskId, {
        type: 'tool.result',
        spanId: typeof value.toolCallId === 'string' ? `${value.toolCallId}:result` : undefined,
        parentSpanId: typeof value.toolCallId === 'string' ? value.toolCallId : modelAttempt?.parentSpanId,
        source: 'tool',
        sourceReference,
        payload: { taskId, stepId: stepId ?? null, toolName: value.toolName, output: value.output ?? value.result, modelAttempt },
      });
    } else if (partType === 'tool-error') {
      await this.appendTaskEvent(taskId, {
        type: 'tool.failed',
        spanId: typeof value.toolCallId === 'string' ? `${value.toolCallId}:error` : undefined,
        parentSpanId: typeof value.toolCallId === 'string' ? value.toolCallId : modelAttempt?.parentSpanId,
        source: 'tool',
        sourceReference,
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
    await this.traces.update(trace.id, {
      status,
      completedAt: status === 'running' ? null : new Date(),
    });
  }

  async queryTrace(projectId: string, traceId: string) {
    const project = await this.projects.findOne({ where: { id: projectId } });
    if (!project) return null;
    const trace = await this.traces.findOne({ where: { id: traceId, projectId } });
    if (!trace) return null;
    const [events, storedSnapshots, checkpoints] = await Promise.all([
      this.events.find({ where: { traceId }, order: { sequence: 'ASC' } }),
      this.snapshots.find({ where: { traceId }, order: { createdAt: 'ASC' } }),
      this.checkpoints.find({ where: { traceId }, order: { version: 'ASC', createdAt: 'ASC' } }),
    ]);
    const bodyDigests = storedSnapshots.map((snapshot) => snapshot.bodyDigest).filter((digest): digest is string => Boolean(digest));
    const bodies = bodyDigests.length > 0 && this.snapshotBodies ? await this.snapshotBodies.findBy({ digest: In(bodyDigests) }) : [];
    const bodyByDigest = new Map(bodies.map((body) => [body.digest, body]));
    const snapshots = storedSnapshots.map((snapshot) => ({
      ...snapshot,
      context: snapshot.context ?? this.parseSnapshotBody(snapshot.bodyDigest ? bodyByDigest.get(snapshot.bodyDigest)?.content : undefined),
    }));
    return { trace, events, snapshots, checkpoints };
  }

  async ensureTaskTrace(taskId: string): Promise<ExecutionTraceEntity | null> {
    const task = await this.tasks.findOne({ where: { id: taskId } });
    if (!task?.projectId) return null;
    if (task.debugTraceId) {
      const existing = await this.traces.findOne({ where: { id: task.debugTraceId, projectId: task.projectId } });
      if (existing) return existing;
    }

    const existing = await this.traces.findOne({ where: { projectId: task.projectId, taskId }, order: { createdAt: 'DESC' } });
    if (existing) {
      if (task.debugTraceId !== existing.id) await this.tasks.update(taskId, { debugTraceId: existing.id });
      return existing;
    }

    return this.createTaskTrace(task);
  }

  private async createTaskTrace(task: TaskEntity): Promise<ExecutionTraceEntity> {
    const trace = await this.traces.save(
      this.traces.create({
        projectId: task.projectId as string,
        agencyId: task.agencyId ?? null,
        taskId: task.id,
        taskStepId: task.stepId ?? null,
        status: 'running',
        schemaVersion: 1,
      }),
    );
    await this.tasks.update(task.id, { debugTraceId: trace.id });
    return trace;
  }

  private async appendEvent(traceId: string, input: AppendTraceEventInput): Promise<TraceEventEntity> {
    return this.serialize(traceId, async () => {
      if (input.sourceReference) {
        const existing = await this.events.findOne({ where: { traceId, sourceReference: input.sourceReference } });
        if (existing) return existing;
      }
      const latest = await this.events.findOne({ where: { traceId }, order: { sequence: 'DESC' } });
      return this.events.save(
        this.events.create({
          traceId,
          sequence: (latest?.sequence ?? 0) + 1,
          type: input.type,
          spanId: input.spanId ?? randomUUID(),
          parentSpanId: input.parentSpanId ?? null,
          actorType: input.actorType ?? 'system',
          actorId: input.actorId ?? null,
          source: input.source ?? 'runtime',
          sourceReference: input.sourceReference ?? null,
          payloadVersion: 1,
          payload: this.redaction.sanitizeRecord(input.payload ?? {}),
          occurredAt: input.occurredAt ?? new Date(),
        }),
      );
    });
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
}
