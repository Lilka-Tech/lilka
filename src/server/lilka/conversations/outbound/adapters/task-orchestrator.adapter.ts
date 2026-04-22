import { Inject, Injectable } from '@nestjs/common';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { TaskStreamService } from '@/server/lilka/tasks/domain/services/task-stream.service';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import {
  type CreateAgencyTaskInput,
  type CreatedTaskRef,
  TaskOrchestratorContract,
} from '../../domain/contracts/task-orchestrator.contract';
import type { TaskProgressChunk } from '../../domain/types/task-progress.type';

@Injectable()
export class TaskOrchestratorAdapter extends TaskOrchestratorContract {
  constructor(
    @Inject(TaskRepository) private readonly taskRepository: TaskRepository,
    @Inject(ExecuteTaskUseCase) private readonly executeTaskUseCase: ExecuteTaskUseCase,
    @Inject(TaskStreamService) private readonly taskStream: TaskStreamService,
  ) {
    super();
  }

  async createAgencyTask(input: CreateAgencyTaskInput): Promise<CreatedTaskRef | null> {
    const task = await this.taskRepository.create({
      type: 'agency',
      input: input.userPrompt,
      agencyId: input.agencyId,
      userProfileId: input.userProfileId,
    });
    if (!task) return null;
    return { id: task.id };
  }

  async executeTask(taskId: string): Promise<void> {
    await this.executeTaskUseCase.execute(taskId);
  }

  subscribeProgress(taskId: string): AsyncIterable<TaskProgressChunk> {
    return this.taskStream.subscribeToProgress(taskId);
  }
}
