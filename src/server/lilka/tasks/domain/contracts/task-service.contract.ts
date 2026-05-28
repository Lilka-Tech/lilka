import type { TaskEntity } from '../entities/task.entity';

export abstract class TaskServiceContract {
  abstract create(data: Partial<TaskEntity>): Promise<TaskEntity | null>;
  abstract execute(id: string): Promise<void>;
}
