import type { CreateAgencyTaskInput, CreatedTaskRef, TaskProgressChunk } from '../dtos/conversation.dto';

export abstract class TaskOrchestratorContract {
  abstract createAgencyTask(input: CreateAgencyTaskInput): Promise<CreatedTaskRef | null>;
  abstract executeTask(taskId: string): Promise<void>;
  abstract subscribeProgress(taskId: string): AsyncIterable<TaskProgressChunk>;
}
