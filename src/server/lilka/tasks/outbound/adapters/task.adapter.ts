import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TaskServiceContract } from '../../domain/contracts/task-service.contract';
import { TaskEntity } from '../../domain/entities/task.entity';
import { CreateTaskUseCase } from '../../domain/use-cases/create-task.use-case';

@Injectable()
export class TaskAdapter implements TaskServiceContract {
  constructor(
    private readonly createTaskUseCase: CreateTaskUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async create(data: Partial<TaskEntity>): Promise<TaskEntity | null> {
    this.logger.info(`input=${JSON.stringify(data).slice(0, 100)}`);
    const created = await this.createTaskUseCase.execute(data as Parameters<typeof this.createTaskUseCase.execute>[0]);
    if (!created) {
      this.logger.info(`completed (failed)`);
      return null;
    }
    this.logger.info(`completed`);
    return created;
  }

  async execute(_id: string): Promise<void> {
    this.logger.info(`id=${_id}`);
    this.logger.info(`completed (no-op)`);
  }
}
