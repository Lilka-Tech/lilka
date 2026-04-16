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
    this.logger.info(`input=${JSON.stringify({ status })}`);
    try {
      const tasks = await this.taskRepository.findByStatus(status);
      this.logger.info(`completed`);
      return tasks;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
