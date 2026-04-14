import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { UpdateTaskInput } from '../dtos/task.dto';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';

@Injectable()
export class UpdateTaskUseCase {
  constructor(
    private readonly taskRepository: TaskRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(data: UpdateTaskInput): Promise<TaskEntity | null> {
    this.logger.info(`Updating task ${data.id}`);
    const task = await this.taskRepository.update(data);
    if (!task) {
      this.logger.warn(`Task ${data.id} not found for update`);
    }
    return task;
  }
}
