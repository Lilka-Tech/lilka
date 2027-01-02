import type { TaskEntity } from '../entities/task.entity';
import type { PendingHumanGateState } from '../types/task.types';

export abstract class TaskLifecycleNotifierContract {
  abstract notifyCompleted(taskId: string, agencyId: string | null): Promise<void>;
  abstract notifyFailed(taskId: string, agencyId: string | null): Promise<void>;
  abstract notifyUpdated(task: TaskEntity): Promise<void>;
  notifyAwaitingHuman?(_taskId: string, _agencyId: string | null, _gate: PendingHumanGateState): Promise<void>;
}
