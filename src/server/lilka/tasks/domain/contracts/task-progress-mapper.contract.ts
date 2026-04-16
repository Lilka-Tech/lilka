import type { TaskProgressChunk } from '../types/task-progress-chunk.type';

export abstract class TaskProgressMapperContract {
  abstract mapChunk(taskId: string, chunk: { type: string; [key: string]: unknown }): TaskProgressChunk | null;
}
