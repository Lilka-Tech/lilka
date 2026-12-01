import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { HookRuntimeEvent } from '@/server/lilka/hooks/application/runtime';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import type { EmittableLifecycleEvent } from '../../domain/services/stable-agent-lifecycle';
import { HookTraceOutbox } from './hook-trace-outbox';

@Injectable()
export class HookLifecycleTraceWriter implements OnModuleInit, OnModuleDestroy {
  private readonly flushes = new Map<string, Promise<void>>();
  private readonly pending = new Map<string, Array<{ runtime: HookRuntimeEvent; boundary: EmittableLifecycleEvent }>>();
  private readonly logger = new Logger(HookLifecycleTraceWriter.name);
  private readonly outbox: HookTraceOutbox;
  private recovery?: Promise<void>;
  private recoveryTimer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly db: DataSource,
    private readonly traces: ExecutionTraceService,
  ) {
    this.outbox = new HookTraceOutbox(db);
  }

  async onModuleInit(): Promise<void> {
    await this.recoverPending().catch(() => this.logger.warn('Hook trace delivery deferred; durable entries retained'));
    if (this.outbox.root) {
      this.recoveryTimer = setInterval(() => {
        void this.recoverPending().catch(() => this.logger.warn('Hook trace delivery deferred; durable entries retained'));
      }, 10_000);
      this.recoveryTimer.unref?.();
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.recoveryTimer) clearInterval(this.recoveryTimer);
    await this.recovery?.catch(() => {});
  }

  async recoverPending(): Promise<void> {
    if (this.recovery) return this.recovery;
    const recovery = (async () => {
      let failed = false;
      for (const delivery of await this.outbox.deliveries()) {
        if (!delivery.entry) {
          failed = true;
          continue;
        }
        const { boundary, runtime } = delivery.entry;
        // Explicit project deletion also removes its diagnostic authority. Do not recreate its trace.
        if (!(await this.db.getRepository(ProjectEntity).existsBy({ id: boundary.projectId }))) {
          await this.outbox.acknowledge(delivery.path);
          continue;
        }
        try {
          if (runtime) this.addPending(runtime, boundary);
          await this.queueFlush(boundary);
          await this.outbox.acknowledge(delivery.path);
        } catch {
          failed = true;
        }
      }
      if (failed) throw new Error('HOOK_TRACE_OUTBOX_DELIVERY_PENDING');
    })();
    this.recovery = recovery;
    try {
      await recovery;
    } finally {
      if (this.recovery === recovery) this.recovery = undefined;
    }
  }

  async record(runtime: HookRuntimeEvent, boundary: EmittableLifecycleEvent): Promise<void> {
    if (!boundary.projectId) return;
    const delivery = await this.outbox.enqueue(boundary, runtime);
    this.addPending(runtime, boundary);
    await this.queueFlush(boundary);
    await this.outbox.acknowledge(delivery);
  }

  private addPending(runtime: HookRuntimeEvent, boundary: EmittableLifecycleEvent): void {
    const runId = this.queueKey(boundary);
    const pending = this.pending.get(runId) ?? [];
    if (
      !pending.some(
        ({ runtime: item }) =>
          item.hookExecutionId === runtime.hookExecutionId &&
          item.actionId === runtime.actionId &&
          item.attempt === runtime.attempt &&
          item.status === runtime.status,
      )
    )
      pending.push({ runtime, boundary: { ...boundary } });
    this.pending.set(runId, pending);
  }

  async flush(boundary: EmittableLifecycleEvent): Promise<void> {
    const terminal = boundary.boundary === 'run' && ['after', 'error', 'cancel'].includes(boundary.phase);
    const delivery = terminal ? await this.outbox.enqueue(boundary) : null;
    await this.queueFlush(boundary);
    await this.outbox.acknowledge(delivery);
  }

  private async queueFlush(boundary: EmittableLifecycleEvent): Promise<void> {
    const runId = this.queueKey(boundary);
    const previous = this.flushes.get(runId) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(() => this.flushRun(boundary));
    this.flushes.set(runId, next);
    try {
      await next;
    } finally {
      if (this.flushes.get(runId) === next) this.flushes.delete(runId);
    }
  }

  private async flushRun(boundary: EmittableLifecycleEvent): Promise<void> {
    const runId = boundary.runId ?? boundary.operationId;
    const key = this.queueKey(boundary);
    const pending = [...(this.pending.get(key) ?? [])];
    if (!boundary.projectId) return;
    const terminal = boundary.boundary === 'run' && ['after', 'error', 'cancel'].includes(boundary.phase);
    if (!pending?.length && !terminal) return;
    const traces = this.db.getRepository(ExecutionTraceEntity);
    const trace =
      (await traces.findOneBy({
        projectId: boundary.projectId,
        generationRunId: runId,
      })) ??
      (pending?.length
        ? await traces.save(
            traces.create({
              projectId: boundary.projectId,
              conversationId: boundary.conversationId ?? null,
              generationRunId: runId,
              kind: boundary.taskId ? 'task' : 'conversation',
              taskId: boundary.taskId ?? null,
              status: 'running',
              schemaVersion: 2,
              lastEventSequence: 0,
              startedAt: new Date(),
            }),
          )
        : null);
    if (!trace) return;
    if (boundary.taskId && !trace.taskId) await traces.update(trace.id, { taskId: boundary.taskId });
    if (boundary.conversationId && !trace.conversationId) {
      await traces.update(trace.id, {
        conversationId: boundary.conversationId,
      });
    }
    for (const { runtime: item, boundary: eventBoundary } of pending ?? []) {
      await this.traces.appendExecutionEvent(trace.id, {
        type: `hook.action.${item.status}`,
        source: 'hook',
        status: item.status,
        toolCallId: eventBoundary.boundary === 'tool' ? eventBoundary.operationId : null,
        idempotencyKey: `${item.hookExecutionId}:${item.actionId ?? 'plan'}:${item.attempt}:${item.status}`,
        payload: {
          hookExecutionId: item.hookExecutionId,
          actionExecutionId: item.actionExecutionId,
          actionId: item.actionId,
          planRevision: item.planRevision,
          event: item.event,
          ...(eventBoundary.triggerId
            ? {
                trigger: {
                  kind: eventBoundary.trigger,
                  id: eventBoundary.triggerId,
                },
              }
            : {}),
          attempt: item.attempt,
          ...(item.timingMs !== undefined ? { timingMs: item.timingMs } : {}),
          condition: item.condition,
          effectTypes: item.effectTypes,
          identity: item.identity,
          ...(item.provenance ?? {}),
          ...(item.metadata ? { metadata: item.metadata } : {}),
          errorCode: item.errorCode,
          cancellationReason: item.cancellationReason,
        },
      });
      if (item.status === 'completed' && item.metadata?.memoryWarnings?.length) {
        try {
          await this.traces.appendExecutionEvent(trace.id, {
            type: 'memory.context.degraded',
            source: 'hook',
            status: 'degraded',
            idempotencyKey: `${item.hookExecutionId}:${item.actionId ?? 'plan'}:${item.attempt}:memory-degraded`,
            payload: {
              summary: 'Memory retrieval is incomplete; inspect warnings before relying on it.',
              actionId: item.actionId,
              warnings: item.metadata.memoryWarnings,
            },
          });
        } catch {
          this.logger.warn('Unable to persist memory retrieval degradation diagnostic');
        }
      }
    }
    const remaining = (this.pending.get(key) ?? []).slice(pending.length);
    if (remaining.length) this.pending.set(key, remaining);
    else this.pending.delete(key);
    if (terminal && trace.status === 'running') {
      await this.traces.closeExecution(trace.id, boundary.phase === 'cancel' ? 'cancelled' : boundary.phase === 'error' ? 'failed' : 'completed', {
        operationId: boundary.operationId,
        generationRunId: runId,
        source: 'hook-lifecycle',
      });
    }
  }

  private queueKey(boundary: EmittableLifecycleEvent): string {
    return `${boundary.projectId ?? ''}:${boundary.runId ?? boundary.operationId}`;
  }
}
