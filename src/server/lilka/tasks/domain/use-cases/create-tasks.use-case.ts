import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import type { CreateTaskInput } from '../types/task.types';
import { ExecuteTaskUseCase } from './execute-task.use-case';

/**
 * Batch variant of CreateTaskUseCase. `userProfileId` flows through the
 * input — callers (conversations adapter, etc.) set it. Direct tRPC
 * callers leave it null; QueryPlanQuotaUseCase handles null-owner rows.
 */
@Injectable()
export class CreateTasksUseCase {
  constructor(
    private readonly taskRepository: TaskRepository,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
    @InjectPinoLogger(CreateTasksUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(data: CreateTaskInput[]): Promise<TaskEntity[]> {
    this.logger.info(`input=${JSON.stringify({ count: data.length })}`);
    try {
      const tasks = await this.taskRepository.createMany(data);
      for (const task of tasks) {
        if (task.dependsOnTaskId) continue;
        this.executeTaskUseCase.execute(task.id).catch((err) => {
          const stack = err instanceof Error ? err.stack || err.message : String(err);
          this.logger.error(`Execution error for task ${task.id}: ${stack}`, err);
        });
      }
      this.logger.info(`completed`);
      return tasks;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
