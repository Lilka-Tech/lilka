import { createHash } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { In, Repository } from 'typeorm';
import { ProjectAutoIntegrationService } from '@/server/lilka/change-scopes/domain/services/project-auto-integration.service';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/domain/services/execution-trace.service';
import { HarnessCheckpointService } from '@/server/lilka/harness/domain/services/harness-checkpoint.service';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskEntity } from '../entities/task.entity';
import type { TaskTerminalOutcome } from '../types/task.types';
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
    const terminalOutcome: TaskTerminalOutcome = {
      status: input.status,
      summary: input.summary ?? null,
      validation: input.validation ?? null,
      revisionId: input.revisionId ?? null,
      failureCode: input.failureCode ?? null,
      failureMessage: input.failureMessage ?? null,
      evidence: input.evidence ?? [],
      reason: input.reason ?? null,
      executionAttemptId: input.executionAttemptId ?? null,
    };
    const patch = {
      status: input.status,
      ...(input.summary !== undefined ? { output: input.summary } : {}),
      terminalOutcome,
      executionRunnerId: null,
      executionHeartbeatAt: null,
    };
    const result = input.executionAttemptId
      ? await this.tasks.update(
          {
            id: input.taskId,
            status: TaskStatus.RUNNING,
            executionRunnerId: input.executionAttemptId,
          },
          patch,
        )
      : await this.tasks.update({ id: input.taskId, status: In([TaskStatus.PENDING, TaskStatus.RUNNING]) }, patch);
    const task = await this.tasks.findOne({ where: { id: input.taskId } });
    const applied = Boolean(result.affected);
    if (applied && task) {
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
      if (input.status === TaskStatus.COMPLETED && task) {
        void this.moduleRef
          ?.get(ProjectAutoIntegrationService, { strict: false })
          ?.onTaskCompleted(task)
          .catch((error) => {
            this.logger.warn(`taskId="${task.id}" auto-integration failed: ${error instanceof Error ? error.message : String(error)}`);
          });
      }
      void this.moduleRef
        ?.get(HarnessCheckpointService, { strict: false })
        ?.taskCompleted(task);
    }
    const acceptedOutcome = task?.terminalOutcome ?? terminalOutcome;
    const acceptedAttemptId = acceptedOutcome.executionAttemptId ?? input.executionAttemptId ?? 'unscoped';
    const terminalOutcomeId = createHash('sha256').update(`${input.taskId}:${acceptedAttemptId}`).digest('hex');
    return { task, applied, terminalOutcomeId, duplicate: !applied, outcome: acceptedOutcome };
  }
}
