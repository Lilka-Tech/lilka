import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { TaskRepository } from '../repositories/task.repository';
import { TaskExecutionService } from './task-execution.service';
import { TaskStreamService } from './task-stream.service';

@Injectable()
export class TaskDependencyService {
  constructor(
    private readonly repo: TaskRepository,
    private readonly execution: TaskExecutionService,
    private readonly stream: TaskStreamService,
  ) {}

  @OnEvent('step.completed')
  async onStepCompleted({ taskId, stepId }: { taskId: string; stepId: string }) {
    const task = await this.repo.findById(taskId);
    if (!task) return;

    task.completedStepIds = task.completedStepIds ?? [];

    if (!task.completedStepIds.includes(stepId)) {
      task.completedStepIds.push(stepId);
      await this.repo.save(task);
      this.stream.publish(task);
    }

    await this.tryRunPending();
  }

  @OnEvent('task.completed')
  async onTaskCompleted() {
    await this.tryRunPending();
  }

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
