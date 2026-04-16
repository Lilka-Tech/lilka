import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TaskRepository } from '../repositories/task.repository';
import { TaskExecutionService } from './task-execution.service';

@Injectable()
export class TaskDependencyService {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repo: TaskRepository,
    private readonly execution: TaskExecutionService,
  ) {}

  async tryRunPending() {
    this.logger.info(`input=`);
    const tasks = await this.repo.findByStatus('pending');

    for (const task of tasks) {
      if (!task.dependsOnTaskId) continue;

      const dependency = await this.repo.findById(task.dependsOnTaskId);
      if (!dependency) continue;

      const ready = dependency.status === 'completed' || (task.targetStepId && dependency.completedStepIds?.includes(task.targetStepId));

      if (ready) {
        this.execution.executeSafely(task.id);
      }
    }
    this.logger.info(`completed`);
  }
}
