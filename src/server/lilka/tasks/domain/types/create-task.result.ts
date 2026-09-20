import type { TaskEntity } from '../entities/task.entity';
import type { CloudTaskDispatchPayload } from './task.types';

export type CreateTaskResult = {
  task: TaskEntity | null;
  cloudTask?: CloudTaskDispatchPayload | null;
};
