import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { PinoLogger } from 'nestjs-pino';
import { TaskLifecycleNotifierContract } from '../../domain/contracts/task-lifecycle-notifier.contract';
import type { TaskEntity } from '../../domain/entities/task.entity';
import { TaskDependencyService } from '../../domain/services/task-dependency.service';

@Injectable()
export class TaskLifecycleNotifierAdapter implements TaskLifecycleNotifierContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly moduleRef: ModuleRef,
  ) {}

  async notifyCompleted(taskId: string, _agencyId: string | null): Promise<void> {
    this.logger.info(`Task ${taskId} completed, checking pending dependencies`);
    await this.getTaskDependencyService().tryRunPending();
    this.logger.info(`completed`);
  }

  async notifyUpdated(task: TaskEntity): Promise<void> {
    this.logger.info(`Task ${task.id} updated, checking pending dependencies`);
    await this.getTaskDependencyService().tryRunPending();
    this.logger.info(`completed`);
  }

  private getTaskDependencyService(): TaskDependencyService {
    return this.moduleRef.get(TaskDependencyService, { strict: false });
  }
}
