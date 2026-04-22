import type { TaskProgressChunk } from '../types/task-progress.type';

export interface CreateAgencyTaskInput {
  userPrompt: string;
  agencyId: string;
  userProfileId: string;
}

export interface CreatedTaskRef {
  id: string;
}

/**
 * Port for the agency-task orchestration lifecycle consumed by the
 * conversations module:
 *
 *  1. `createAgencyTask` — persist a pending task row without firing
 *     execution, returning a minimal `{ id }` handle.
 *  2. `subscribeProgress` — attach a listener BEFORE dispatching the task
 *     so fast steps cannot emit deltas before anyone is listening.
 *  3. `executeTask` — fire-and-forget trigger; terminal state is signalled
 *     through the progress stream's `done`/`error` chunk.
 */
export abstract class TaskOrchestratorContract {
  abstract createAgencyTask(input: CreateAgencyTaskInput): Promise<CreatedTaskRef | null>;
  abstract executeTask(taskId: string): Promise<void>;
  abstract subscribeProgress(taskId: string): AsyncIterable<TaskProgressChunk>;
}
