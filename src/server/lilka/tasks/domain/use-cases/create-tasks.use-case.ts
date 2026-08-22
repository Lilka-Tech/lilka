import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { WorkspaceLineageService } from '@/server/lilka/workspace-lineages/domain/services/workspace-lineage.service';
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
    @Optional() private readonly workspaceLineages?: WorkspaceLineageService,
  ) {}

  async execute(data: CreateTaskInput[]): Promise<TaskEntity[]> {
    this.logger.debug(`input=${JSON.stringify({ count: data.length })}`);
    try {
      const createdTasks = await this.taskRepository.createMany(data);
      const tasks = await Promise.all(
        createdTasks.map((task, index) =>
          task.useWorktree && this.workspaceLineages ? this.workspaceLineages.initializeTask(task, data[index]?.workspaceStrategy) : Promise.resolve(task),
        ),
      );
      for (const task of tasks) {
        if (task.dependsOnTaskId) continue;
        this.executeTaskUseCase.execute(task.id).catch((err) => {
          const stack = err instanceof Error ? err.stack || err.message : String(err);
          this.logger.error(`Execution error for task ${task.id}: ${stack}`, err);
        });
      }
      this.logger.debug(`completed`);
      return tasks;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
