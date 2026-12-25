import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import type { TaskExecutionEvent } from '../dtos/task-execution.dto';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { TaskAbortRegistryService } from './task-abort-registry.service';
import { TaskExecutionRecoveryService } from './task-execution-recovery.service';
import { TASK_INTERRUPTED_NO_EXECUTOR_MESSAGE } from './task-orphan.helper';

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
    private readonly recoveryService: TaskExecutionRecoveryService,
  ) {}

  async prepare(taskId: string): Promise<TaskExecutionSubscribePrepareResult> {
    const task = await this.repo.findById(taskId);
    if (!task) {
      this.logger.warn(`taskId="${taskId}" not found for subscription`);
      return { continueLive: false, replay: [] };
    }

    if (task.status === TaskStatus.RUNNING && !this.abortRegistry.isActive(taskId)) {
      if (!this.recoveryService.isLeaseStale(task)) return { continueLive: true, replay: [] };
      this.logger.warn(`taskId="${taskId}" has an expired execution lease — requesting recovery`);
      const recovered = await this.recoveryService.recoverTask(task);
      return recovered ? { continueLive: true, replay: [] } : { continueLive: false, replay: [] };
    }

    if (task.status !== TaskStatus.RUNNING && task.status !== TaskStatus.PENDING && task.status !== TaskStatus.WAITING_HUMAN) {
      return { continueLive: false, replay: [this.toTerminalEvent(task)] };
    }

    return { continueLive: true, replay: [] };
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
