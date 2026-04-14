import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';

@Injectable()
export class QueryTasksByStatusUseCase {
  constructor(
    private readonly taskRepository: TaskRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(status: TaskEntity['status']): Promise<TaskEntity[]> {
    this.logger.info(`Querying tasks with status ${status}`);
    const tasks = await this.taskRepository.findByStatus(status);
    this.logger.info(`Found ${tasks.length} tasks with status ${status}`);
    return tasks;
  }
}
