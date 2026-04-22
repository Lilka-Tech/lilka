import type { TaskEntity, TaskType } from '../entities/task.entity';

/** Persistence payload used by TaskRepository to create a new task row. */
export interface TaskCreatePayload {
  type: TaskType;
  input?: string;
  agencyId?: string;
  stepId?: string;
  commandId?: string;
  targetStepId?: string;
  dependsOnTaskId?: string;
  /** UserProfile.id that owns this task (for quota aggregation). */
  userProfileId?: string;
  /** Direct agent reference for subagent/agent-kind tasks. */
  agentId?: string;
}

/** Persistence payload used by TaskRepository to update a task row. */
export interface TaskUpdatePayload {
  id: string;
  input?: string;
  output?: string | null;
  targetStepId?: string;
  dependsOnTaskId?: string;
  completedStepIds?: string[];
  status?: TaskEntity['status'];
}
