import type { Result } from '@/server/shared/helpers/result.helper';
import type { TaskEntity } from '../entities/task.entity';

export abstract class TaskServiceContract {
  abstract findAll(): Promise<Result<TaskEntity[]>>;
  abstract findById(id: string): Promise<Result<TaskEntity>>;
  abstract findByStatus(status: string): Promise<Result<TaskEntity[]>>;
  abstract create(data: Partial<TaskEntity>): Promise<Result<TaskEntity>>;
  abstract update(id: string, data: Partial<TaskEntity>): Promise<Result<TaskEntity>>;
  abstract delete(id: string): Promise<Result<void>>;
  abstract execute(id: string): Promise<Result<void>>;
}
