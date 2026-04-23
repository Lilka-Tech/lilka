import { Injectable } from '@nestjs/common';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { TaskStreamService } from '@/server/lilka/tasks/domain/services/task-stream.service';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { TaskOrchestratorContract } from '../../domain/contracts/task-orchestrator.contract';
import type { CreateAgencyTaskInput, CreatedTaskRef } from '../../domain/dtos/conversation.dto';
import type { TaskProgressChunk } from '../../domain/dtos/conversation.dto';

@Injectable()
export class TaskOrchestratorAdapter implements TaskOrchestratorContract {
  constructor(
    private readonly taskRepository: TaskRepository,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
    private readonly taskStream: TaskStreamService,
  ) {}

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
