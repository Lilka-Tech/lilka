import type { CreateAgencyTaskInput, CreatedTaskRef, TaskProgressChunk } from '../dtos/conversation.dto';

export abstract class TaskOrchestratorContract {
  abstract createRawTask(input: { userPrompt: string; userProfileId: string }): Promise<CreatedTaskRef | null>;
  abstract createAgencyTask(input: CreateAgencyTaskInput): Promise<CreatedTaskRef | null>;
  abstract updateTaskExecutionState(taskId: string, status: 'running' | 'completed' | 'failed' | 'cancelled', output?: string | null): Promise<void>;
  abstract executeTask(taskId: string): Promise<void>;
  abstract subscribeProgress(taskId: string): AsyncIterable<TaskProgressChunk>;
}
