import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';

@Injectable()
export class QueryTaskByIdUseCase {
  constructor(
    private readonly taskRepository: TaskRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<TaskEntity | null> {
    this.logger.info(`Querying task ${id}`);
    const task = await this.taskRepository.findById(id);
    if (!task) {
      this.logger.warn(`Task ${id} not found`);
    }
    return task;
  }
}
