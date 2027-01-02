import { createHash } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { In, Repository } from 'typeorm';
import { HarnessCheckpointService } from '@/server/lilka/harness/application/services/harness-checkpoint.service';
import { assertHistoryDiagnosticWriteAllowed, HistoryDiagnosticRevokedError } from '@/server/lilka/memories/domain/services/history-diagnostic-write-guard';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { runSerializedManagerTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { TaskEntity } from '../entities/task.entity';
import type { TaskTerminalOutcome } from '../types/task.types';
import { stripStaleRunningStepExecutions } from './task-execution-checkpoint.service';
import { TaskLiveEventService } from './task-live-event.service';

export type TaskTerminalStatus = TaskStatus.COMPLETED | TaskStatus.FAILED | TaskStatus.CANCELLED;

/**
 * The single atomic seam for every terminal task transition. Repeated model,
 * cancellation, recovery, or exception paths observe the first recorded
 * outcome instead of overwriting it.
 */
@Injectable()
export class TaskTerminalService {
  constructor(
    @InjectRepository(TaskEntity)
    private readonly tasks: Repository<TaskEntity>,
    private readonly liveEvents: TaskLiveEventService,
    @InjectPinoLogger(TaskTerminalService.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly traces?: ExecutionTraceService,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  async finalize(input: {
    taskId: string;
    status: TaskTerminalStatus;
    summary?: string | null;
    output?: string | null;
    walkthrough?: string | null;
    executionAttemptId?: string | null;
    validation?: string | null;
    revisionId?: string | null;
    failureCode?: string | null;
    failureMessage?: string | null;
    evidence?: Array<{ kind: string; ref: string; label?: string }>;
    actorType?: 'agent' | 'user' | 'system';
    actorId?: string | null;
    reason?: string | null;
  }): Promise<{ task: TaskEntity | null; applied: boolean; terminalOutcomeId: string; duplicate: boolean; outcome: TaskTerminalOutcome }> {
    const cleanWalkthrough = typeof input.walkthrough === 'string' && input.walkthrough.trim() ? input.walkthrough.trim() : undefined;
    const terminalOutcome: TaskTerminalOutcome = {
      status: input.status,
      summary: input.summary ?? null,
      ...(cleanWalkthrough ? { walkthrough: cleanWalkthrough } : {}),
      validation: input.validation ?? null,
      revisionId: input.revisionId ?? null,
      failureCode: input.failureCode ?? null,
      failureMessage: input.failureMessage ?? null,
      evidence: input.evidence ?? [],
      reason: input.reason ?? null,
      executionAttemptId: input.executionAttemptId ?? null,
    };
    const persistedOutput = input.output !== undefined ? input.output : input.summary;
    const patch = {
      status: input.status,
      ...(persistedOutput !== undefined ? { output: persistedOutput } : {}),
      terminalOutcome,
      pendingHumanGate: null,
      pendingResumeRoute: null,
      executionRunnerId: null,
      executionHeartbeatAt: null,
    };
    let revoked = false;
    const persist = async (repository: Repository<TaskEntity>, current: TaskEntity | null) => {
      if (!current) return { affected: 0 };
      // Terminal progress is derived from the current row under the same atomic
      // lease guard, never from the executor's initial checkpoint snapshot.
      const terminalPatch = {
        ...patch,
        stepExecutions: current.stepExecutions
          ? stripStaleRunningStepExecutions(current.stepExecutions).map((record) =>
              record.status === 'waiting_human'
                ? { ...record, status: 'skipped' as const, completedAt: record.completedAt ?? new Date().toISOString() }
                : record,
            )
          : undefined,
      };
      return input.executionAttemptId
        ? await repository.update(
            {
              id: input.taskId,
              status: TaskStatus.RUNNING,
              executionRunnerId: input.executionAttemptId,
            },
            terminalPatch,
          )
        : await repository.update({ id: input.taskId, status: In([TaskStatus.PENDING, TaskStatus.RUNNING, TaskStatus.WAITING_HUMAN]) }, terminalPatch);
    };
    const result = this.tasks.manager
      ? await runSerializedManagerTransaction(this.tasks.manager, async (manager) => {
          const repository = manager.getRepository(TaskEntity);
          const current = await repository.findOne({ where: { id: input.taskId } });
          if (!current) return { affected: 0 };
          try {
            await assertHistoryDiagnosticWriteAllowed(manager, input.taskId);
          } catch (error) {
            if (!(error instanceof HistoryDiagnosticRevokedError)) throw error;
            revoked = true;
            patch.status = TaskStatus.CANCELLED;
            patch.output = null;
            patch.terminalOutcome = {
              status: TaskStatus.CANCELLED,
              summary: null,
              validation: null,
              revisionId: null,
              failureCode: 'CURATION_REVOKED',
              failureMessage: null,
              evidence: [],
              reason: 'curation-revoked',
              executionAttemptId: input.executionAttemptId ?? null,
            };
          }
          return persist(repository, current);
        })
      : await persist(this.tasks, await this.tasks.findOne({ where: { id: input.taskId } }));
    const task = await this.tasks.findOne({ where: { id: input.taskId } });
    const applied = Boolean(result.affected);
    if (applied && task && !revoked) {
      this.liveEvents.publishTask(task);
      this.liveEvents.publish(task.id, {
        source: 'task',
        kind: `task.${input.status}`,
        type: input.status === TaskStatus.FAILED ? 'error' : 'done',
        taskId: task.id,
        status: input.status,
        ...(input.reason ? { error: input.reason } : {}),
        terminalOutcome,
      });
      try {
        await this.traces?.appendTaskEvent(task.id, {
          type: 'task.terminal',
          actorType: input.actorType ?? 'system',
          actorId: input.actorId ?? null,
          source: 'task-terminal',
          payload: { taskId: task.id, ...terminalOutcome },
        });
        await this.traces?.finishTask(
          task.id,
          input.status === TaskStatus.COMPLETED ? 'completed' : input.status === TaskStatus.CANCELLED ? 'cancelled' : 'failed',
          terminalOutcome,
        );
      } catch (error) {
        this.logger.warn(`taskId="${task.id}" failed to trace terminal outcome: ${error instanceof Error ? error.message : String(error)}`);
      }
      try {
        await this.moduleRef?.get(HarnessCheckpointService, { strict: false })?.taskCompleted(task);
      } catch (error) {
        this.logger.warn(`taskId="${task.id}" harness checkpoint unavailable: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    const acceptedOutcome = revoked ? patch.terminalOutcome : (task?.terminalOutcome ?? terminalOutcome);
    const acceptedAttemptId = acceptedOutcome.executionAttemptId ?? input.executionAttemptId ?? 'unscoped';
    const terminalOutcomeId = createHash('sha256').update(`${input.taskId}:${acceptedAttemptId}`).digest('hex');
    return { task, applied, terminalOutcomeId, duplicate: !applied, outcome: acceptedOutcome };
  }
}
