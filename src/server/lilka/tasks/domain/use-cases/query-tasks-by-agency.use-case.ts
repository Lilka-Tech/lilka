import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';

@Injectable()
export class QueryTasksByAgencyUseCase {
  constructor(
    private readonly taskRepository: TaskRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(agencyId: string): Promise<TaskEntity[]> {
    this.logger.info(`Querying tasks for agency ${agencyId}`);
    const tasks = await this.taskRepository.findByAgencyId(agencyId);
    this.logger.info(`Found ${tasks.length} tasks for agency ${agencyId}`);
    return tasks;
  }
}
