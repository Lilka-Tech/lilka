import type { Result } from '@/server/shared/types/result-helper.type';
import type { TaskEntity } from '../entities/task.entity';

export abstract class TaskServiceContract {
  abstract create(data: Partial<TaskEntity>): Promise<Result<TaskEntity>>;
  abstract execute(id: string): Promise<void>;
}
