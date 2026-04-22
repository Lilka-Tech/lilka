/**
 * Narrow view of a task-progress chunk consumed by the conversations module.
 * Conversations only branches on `'done' | 'error' | 'text-delta'` and reads
 * `text`; the open-ended `type` union keeps forwarding non-breaking if the
 * upstream tasks module adds new chunk kinds.
 */
export interface TaskProgressChunk {
  taskId: string;
  type: 'text-delta' | 'error' | 'done' | (string & {});
  text?: string;
}
