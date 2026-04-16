import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { CreateTaskInput } from '../dtos/task.dto';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { TaskExecutionService } from '../services/task-execution.service';

@Injectable()
export class CreateTasksUseCase {
  constructor(
    private readonly taskRepository: TaskRepository,
    private readonly taskExecutionService: TaskExecutionService,
    private readonly logger: PinoLogger,
  ) {}

  async execute(data: CreateTaskInput[]): Promise<TaskEntity[]> {
    this.logger.info(`input=${JSON.stringify({ count: data.length })}`);
    try {
      const tasks = await this.taskRepository.createMany(data);
      this.taskExecutionService.runIndependent(tasks);
      this.logger.info(`completed`);
      return tasks;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
