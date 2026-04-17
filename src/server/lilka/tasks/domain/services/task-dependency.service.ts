import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TaskRepository } from '../repositories/task.repository';
import { ExecuteTaskUseCase } from '../use-cases/execute-task.use-case';

@Injectable()
export class TaskDependencyService {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repo: TaskRepository,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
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
        this.executeTaskUseCase.execute(task.id).catch((err) => {
          const stack = err instanceof Error ? err.stack || err.message : String(err);
          this.logger.error(`Execution error for task ${task.id}: ${stack}`, err);
        });
      }
    }
    this.logger.info(`completed`);
  }
}
