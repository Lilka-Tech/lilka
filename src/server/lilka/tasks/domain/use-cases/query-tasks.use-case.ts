import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import type { QueryTasksFilter } from '../types/task.types';

export type { QueryTasksFilter };

@Injectable()
export class QueryTasksUseCase {
  constructor(
    private readonly taskRepository: TaskRepository,
    @InjectPinoLogger(QueryTasksUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(filter?: QueryTasksFilter): Promise<TaskEntity[]> {
    this.logger.debug(`input=${JSON.stringify(filter ?? {})}`);
    try {
      const tasks = await this.taskRepository.findAll(filter);
      this.logger.debug(`completed`);
      return tasks;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
