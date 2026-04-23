import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import type { TaskProgressChunk } from '../dtos/task.dto';

export abstract class TaskProgressSerializerContract {
  abstract serialize(taskId: string, chunk: DomainStreamChunk): TaskProgressChunk | null;
}
