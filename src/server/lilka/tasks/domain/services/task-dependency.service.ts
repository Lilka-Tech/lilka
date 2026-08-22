import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskRepository } from '../repositories/task.repository';

@Injectable()
export class TaskDependencyService {
  constructor(
    @InjectPinoLogger(TaskDependencyService.name)
    private readonly logger: PinoLogger,
    private readonly repo: TaskRepository,
  ) {}

  async tryRunPending(): Promise<string[]> {
    this.logger.debug(`input=`);
    const tasks = await this.repo.findByStatus(TaskStatus.PENDING);
    const readyTaskIds: string[] = [];

    for (const task of tasks) {
      if (!task.dependsOnTaskId) continue;

      const dependency = await this.repo.findById(task.dependsOnTaskId);
      if (!dependency) continue;

      const ready = task.targetStepId ? dependency.completedStepIds?.includes(task.targetStepId) : dependency.status === TaskStatus.COMPLETED;

      if (ready) {
        readyTaskIds.push(task.id);
      }
    }
    this.logger.debug(`completed`);
    return readyTaskIds;
  }
}
