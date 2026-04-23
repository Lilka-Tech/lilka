import type { Result } from '@/server/shared/types/result-helper.type';
import type { TaskSnapshot } from '../types/task-snapshot.type';

export abstract class TaskContract {
  abstract findById(id: string): Promise<Result<TaskSnapshot>>;
}
