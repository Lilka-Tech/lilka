import type { TaskMessageStreamEvent } from '../../domain/services/message-stream.service';

export function toTaskMessageStreamEvent(event: TaskMessageStreamEvent): Record<string, unknown> {
  return sanitizeForJson({
    ...event,
    id: event.id,
    sequence: event.sequence,
    taskId: event.taskId,
    stepId: typeof event.stepId === 'string' ? event.stepId : 'unknown',
    createdAt: typeof event.createdAt === 'string' ? event.createdAt : new Date().toISOString(),
  }) as Record<string, unknown>;
}

function sanitizeForJson(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Error) return { message: value.message, name: value.name };
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'function') return undefined;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'symbol') return undefined;
  if (Array.isArray(value)) return value.map(sanitizeForJson);
  if (typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      const sanitized = sanitizeForJson(val);
      if (sanitized !== undefined) result[key] = sanitized;
    }
    return result;
  }
  return value;
}
