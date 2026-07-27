import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import type { TaskExecutionEvent } from '../dtos/task-execution.dto';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import type { StepExecutionRecord } from '../types/task.types';
import { ExecuteTaskUseCase } from '../use-cases/execute-task.use-case';
import { TaskAbortRegistryService } from './task-abort-registry.service';
import { shouldPreserveTaskProgress } from './task-execution-checkpoint.service';
import { TaskLiveEventService } from './task-live-event.service';
import { canAutoResumeTaskAfterRestart, delay, TASK_INTERRUPTED_NO_EXECUTOR_MESSAGE } from './task-orphan.helper';

export type TaskExecutionSubscribePrepareResult = {
  continueLive: boolean;
  replay: TaskExecutionEvent[];
};

@Injectable()
export class TaskExecutionSubscribeGuardService {
  constructor(
    @InjectPinoLogger(TaskExecutionSubscribeGuardService.name)
    private readonly logger: PinoLogger,
    private readonly repo: TaskRepository,
    private readonly abortRegistry: TaskAbortRegistryService,
    private readonly liveEvents: TaskLiveEventService,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
  ) {}

  async prepare(taskId: string): Promise<TaskExecutionSubscribePrepareResult> {
    const task = await this.repo.findById(taskId);
    if (!task) {
      this.logger.warn(`taskId="${taskId}" not found for subscription`);
      return { continueLive: false, replay: [] };
    }

    if (task.status === TaskStatus.RUNNING && !this.abortRegistry.isActive(taskId)) {
      this.logger.warn(`taskId="${taskId}" is running without an active executor — reconciling orphaned task`);
      return this.resolveOrphanedRunningTask(task);
    }

    if (task.status !== TaskStatus.RUNNING && task.status !== TaskStatus.PENDING) {
      return { continueLive: false, replay: [this.toTerminalEvent(task)] };
    }

    return { continueLive: true, replay: [] };
  }

  private async resolveOrphanedRunningTask(initialTask: TaskEntity): Promise<TaskExecutionSubscribePrepareResult> {
    let task = initialTask;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt > 0) {
        await delay(50 * attempt);
      }

      if (this.abortRegistry.isActive(task.id)) {
        return { continueLive: true, replay: [] };
      }

      const refreshed = await this.repo.findById(task.id);
      if (!refreshed) {
        return { continueLive: false, replay: [] };
      }
      if (refreshed.status !== TaskStatus.RUNNING) {
        return { continueLive: false, replay: [this.toTerminalEvent(refreshed)] };
      }
      task = refreshed;
    }

    if (canAutoResumeTaskAfterRestart(task)) {
      if (shouldPreserveTaskProgress(task)) {
        await this.repo.prepareForResume(task.id);
      } else {
        await this.repo.resetForRetry(task.id);
      }
      const resumed = await this.repo.findById(task.id);
      if (resumed) this.liveEvents.publishTask(resumed);
      this.logger.info(`auto-resumed orphaned running task ${task.id} during subscription`);
      this.executeTaskUseCase.execute(task.id).catch((err) => {
        const stack = err instanceof Error ? err.stack || err.message : String(err);
        this.logger.error(`auto-resume execution error for task ${task.id}: ${stack}`, err);
      });
      return { continueLive: true, replay: [] };
    }

    const failed = await this.failOrphanedRunningTask(task);
    return { continueLive: false, replay: [this.toFailedEvent(failed)] };
  }

  private async failOrphanedRunningTask(task: TaskEntity): Promise<TaskEntity> {
    const output = task.output ?? TASK_INTERRUPTED_NO_EXECUTOR_MESSAGE;
    await this.repo.update({
      id: task.id,
      status: TaskStatus.FAILED,
      output,
      stepExecutions: this.failRunningStepExecutions(task.stepExecutions ?? [], output),
    });
    const refreshed = await this.repo.findById(task.id);
    const failed = refreshed ?? task;
    this.liveEvents.publishTask(failed);
    this.liveEvents.publish(task.id, {
      source: 'task',
      kind: 'task.failed',
      type: 'error',
      taskId: task.id,
      status: TaskStatus.FAILED,
      error: output,
    });
    return failed;
  }

  private failRunningStepExecutions(records: StepExecutionRecord[], output: string): StepExecutionRecord[] {
    const completedAt = new Date().toISOString();
    return records.map((record) => {
      if (record.status !== 'running') return record;
      return {
        ...record,
        status: 'failed',
        output: record.output ?? output,
        completedAt,
      };
    });
  }

  private toTerminalEvent(task: TaskEntity): TaskExecutionEvent {
    if (task.status === TaskStatus.FAILED) {
      return this.toFailedEvent(task);
    }
    return {
      id: `task-${task.id}-${task.status}`,
      sequence: 0,
      taskId: task.id,
      source: 'task',
      kind: `task.${task.status}`,
      type: task.status === TaskStatus.CANCELLED ? 'done' : 'done',
      status: task.status,
      createdAt: (task.updatedAt ?? task.createdAt).toISOString(),
    };
  }

  private toFailedEvent(task: TaskEntity): TaskExecutionEvent {
    const failedRecord = [...(task.stepExecutions ?? [])].reverse().find((record) => record.status === 'failed');
    return {
      id: `task-${task.id}-failed`,
      sequence: 0,
      taskId: task.id,
      source: 'task',
      kind: 'task.failed',
      type: 'error',
      status: TaskStatus.FAILED,
      error: failedRecord?.output ?? task.output ?? TASK_INTERRUPTED_NO_EXECUTOR_MESSAGE,
      createdAt: (task.updatedAt ?? task.createdAt).toISOString(),
    };
  }
}
