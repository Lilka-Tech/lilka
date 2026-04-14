import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { TaskEntity, TaskType } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';

export interface QueryTasksFilter {
  type?: TaskType;
  status?: TaskEntity['status'];
  agencyId?: string;
}

@Injectable()
export class QueryTasksUseCase {
  constructor(
    private readonly taskRepository: TaskRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(filter?: QueryTasksFilter): Promise<TaskEntity[]> {
    this.logger.info('Querying tasks');
    const tasks = await this.taskRepository.findAll(filter);
    this.logger.info(`Found ${tasks.length} tasks`);
    return tasks;
  }
}
