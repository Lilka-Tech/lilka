import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskRepository } from '../repositories/task.repository';
import { ExecuteTaskUseCase } from '../use-cases/execute-task.use-case';

@Injectable()
export class TaskDependencyService {
  constructor(
    @InjectPinoLogger(TaskDependencyService.name)
    private readonly logger: PinoLogger,
    private readonly repo: TaskRepository,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
  ) {}

  async tryRunPending() {
    this.logger.info(`input=`);
    const tasks = await this.repo.findByStatus(TaskStatus.PENDING);

    for (const task of tasks) {
      if (!task.dependsOnTaskId) continue;

      const dependency = await this.repo.findById(task.dependsOnTaskId);
      if (!dependency) continue;

      const ready = task.targetStepId ? dependency.completedStepIds?.includes(task.targetStepId) : dependency.status === TaskStatus.COMPLETED;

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
