import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import type { TaskProgressChunk } from '../types/task-progress-chunk.type';

export abstract class TaskProgressSerializerContract {
  abstract serialize(taskId: string, chunk: DomainStreamChunk): TaskProgressChunk | null;
}
