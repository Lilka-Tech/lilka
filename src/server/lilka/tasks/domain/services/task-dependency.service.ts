import { Injectable } from '@nestjs/common';
import { TaskRepository } from '../repositories/task.repository';
import { TaskExecutionService } from './task-execution.service';

@Injectable()
export class TaskDependencyService {
  constructor(
    private readonly repo: TaskRepository,
    private readonly execution: TaskExecutionService,
  ) {}

  async tryRunPending() {
    const tasks = await this.repo.findByStatus('pending');

    for (const task of tasks) {
      if (!task.dependsOnTaskId) continue;

      const dependency = await this.repo.findById(task.dependsOnTaskId);
      if (!dependency) continue;

      const ready =
        dependency.status === 'completed' ||
        (task.targetStepId && dependency.completedStepIds?.includes(task.targetStepId));

      if (ready) {
        this.execution.executeSafely(task.id);
      }
    }
  }
}
