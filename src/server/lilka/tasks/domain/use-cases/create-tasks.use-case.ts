import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { GetOrCreateUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/get-or-create-user-profile.use-case';
import type { CreateTaskInput } from '../dtos/task.dto';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { ExecuteTaskUseCase } from './execute-task.use-case';

@Injectable()
export class CreateTasksUseCase {
  constructor(
    private readonly taskRepository: TaskRepository,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
    private readonly getOrCreateUserProfileUseCase: GetOrCreateUserProfileUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(data: CreateTaskInput[]): Promise<TaskEntity[]> {
    this.logger.info(`input=${JSON.stringify({ count: data.length })}`);
    try {
      const userProfile = await this.getOrCreateUserProfileUseCase.execute();
      const scoped = data.map((d) => ({ ...d, userProfileId: userProfile.id }));
      const tasks = await this.taskRepository.createMany(scoped);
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
