import type { TaskEntity, TaskType } from '../entities/task.entity';

export interface QueryTasksFilter {
  type?: TaskType;
  status?: TaskEntity['status'];
  agencyId?: string;
}
