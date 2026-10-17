import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/application/services/execution-trace.service';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import type { HookRuntimeEvent } from '@/server/lilka/hooks/application/runtime';
import type { EmittableLifecycleEvent } from '../../domain/services/stable-agent-lifecycle';

@Injectable()
export class HookLifecycleTraceWriter {
  private readonly pending = new Map<string, HookRuntimeEvent[]>();
  private readonly logger = new Logger(HookLifecycleTraceWriter.name);

  constructor(
    private readonly db: DataSource,
    private readonly traces: ExecutionTraceService,
  ) {}

  async record(runtime: HookRuntimeEvent, boundary: EmittableLifecycleEvent): Promise<void> {
    const runId = boundary.runId ?? boundary.operationId;
    const pending = this.pending.get(runId) ?? [];
    pending.push(runtime);
    this.pending.set(runId, pending);
    await this.flush(boundary);
  }

  async flush(boundary: EmittableLifecycleEvent): Promise<void> {
    const runId = boundary.runId ?? boundary.operationId;
    const pending = this.pending.get(runId);
    if (!pending?.length || !boundary.projectId) return;
    const traces = this.db.getRepository(ExecutionTraceEntity);
    const trace =
      (await traces.findOneBy({
        projectId: boundary.projectId,
        generationRunId: runId,
      })) ??
      (await traces.save(
        traces.create({
          projectId: boundary.projectId,
          conversationId: null,
          generationRunId: runId,
          kind: 'conversation',
          status: 'running',
          schemaVersion: 2,
          lastEventSequence: 0,
          startedAt: new Date(),
        }),
      ));
    this.pending.delete(runId);
    for (const item of pending) {
      await this.traces.appendExecutionEvent(trace.id, {
        type: `hook.action.${item.status}`,
        source: 'hook',
        status: item.status,
        toolCallId: boundary.boundary === 'tool' ? boundary.operationId : null,
        idempotencyKey: `${item.hookExecutionId}:${item.actionId ?? 'plan'}:${item.attempt}:${item.status}`,
        payload: {
          hookExecutionId: item.hookExecutionId,
          actionExecutionId: item.actionExecutionId,
          actionId: item.actionId,
          planRevision: item.planRevision,
          event: item.event,
          ...(boundary.triggerId ? { trigger: { kind: boundary.trigger, id: boundary.triggerId } } : {}),
          attempt: item.attempt,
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
  }
}
