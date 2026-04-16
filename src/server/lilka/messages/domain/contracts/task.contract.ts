import type { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import type { Result } from '@/server/shared/types/result-helper.type';

export abstract class TaskContract {
  abstract findById(id: string): Promise<Result<TaskEntity>>;
}
