import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { TaskEntity } from '../entities/task.entity';
import { TaskExecutionService } from '../services/task-execution.service';

@Injectable()
export class RetryTaskUseCase {
  constructor(
    private readonly taskExecutionService: TaskExecutionService,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<TaskEntity | null> {
    this.logger.info(`Retrying task ${id}`);
    const task = await this.taskExecutionService.retryTask(id);
    if (!task) {
      this.logger.warn(`Task ${id} cannot be retried (not found or not failed)`);
    }
    return task;
  }
}
