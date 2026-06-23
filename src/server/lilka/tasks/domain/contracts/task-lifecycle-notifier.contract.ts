import type { TaskEntity } from '../entities/task.entity';

export abstract class TaskLifecycleNotifierContract {
  abstract notifyCompleted(taskId: string, agencyId: string | null): Promise<void>;
  abstract notifyFailed(taskId: string, agencyId: string | null): Promise<void>;
  abstract notifyUpdated(task: TaskEntity): Promise<void>;
}
