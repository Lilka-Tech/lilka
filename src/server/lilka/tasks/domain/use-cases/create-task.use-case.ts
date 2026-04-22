import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { GetOrCreateUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/get-or-create-user-profile.use-case';
import type { CreateTaskInput } from '../dtos/task.dto';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { ExecuteTaskUseCase } from './execute-task.use-case';

@Injectable()
export class CreateTaskUseCase {
  constructor(
    private readonly taskRepository: TaskRepository,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
    private readonly getOrCreateUserProfileUseCase: GetOrCreateUserProfileUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(data: CreateTaskInput): Promise<TaskEntity | null> {
    this.logger.info(`input=${JSON.stringify({ type: data.type })}`);
    try {
      const userProfile = await this.getOrCreateUserProfileUseCase.execute();
      const task = await this.taskRepository.create({ ...data, userProfileId: userProfile.id });
      if (!task) {
        this.logger.warn(`error=Failed to create task`);
        this.logger.info(`completed`);
        return task;
      }

      // Dispatch execution fire-and-forget unless the task is gated by a
      // dependency (then TaskDependencyService will pick it up on completion
      // of the parent).
      if (!task.dependsOnTaskId) {
        this.executeTaskUseCase.execute(task.id).catch((err) => {
          const stack = err instanceof Error ? err.stack || err.message : String(err);
          this.logger.error(`Execution error for task ${task.id}: ${stack}`, err);
        });
      }
      this.logger.info(`completed`);
      return task;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
