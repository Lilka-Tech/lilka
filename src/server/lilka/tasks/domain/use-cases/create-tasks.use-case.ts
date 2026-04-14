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
    this.logger.info(`Creating ${data.length} tasks`);
    const tasks = await this.taskRepository.createMany(data);
    this.taskExecutionService.runIndependent(tasks);
    this.logger.info(`Created ${tasks.length} tasks and dispatched independent ones`);
    return tasks;
  }
}
