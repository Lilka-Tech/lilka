import { logicalPayloadUpperBytes } from '@/client/lilka/utils/stream-presentation-budget';
export function boundTaskCacheRow<T extends object>(task: T): T {
  if (logicalPayloadUpperBytes(task, 16385) <= 16384) return task;
  const source = task as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (logicalPayloadUpperBytes(value, 1025) <= 1024) result[key] = value;
  }
  result.input ??= '[Full input is available in task details]';
  result.output = '[Full output is available in task details]';
  result.stepExecutions = [];
  result.presentation = { detailAvailable: true, taskId: source.id, originalBytes: logicalPayloadUpperBytes(task) };
  return result as T;
}
export function boundTaskCacheRows<T extends object>(tasks: T[]): T[] {
  return tasks.slice(0, 50).map(boundTaskCacheRow);
}
