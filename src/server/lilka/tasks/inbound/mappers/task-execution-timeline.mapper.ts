import type { TaskExecutionEvent, TaskExecutionMessage } from '../../domain/dtos/task-execution.dto';
import type { TaskEntity } from '../../domain/entities/task.entity';
import type { TaskExecutionTimelineResponse } from '../dtos/task.dto';
import { toTaskResponse } from './task-response.mapper';

type TimelineInput = {
  task: TaskEntity;
  messages: TaskExecutionMessage[];
  events: TaskExecutionEvent[];
  isLive: boolean;
};

export function toTaskExecutionTimelineResponse(timeline: TimelineInput): TaskExecutionTimelineResponse {
  return {
    task: toTaskResponse(timeline.task),
    messages: timeline.messages.map(toTaskExecutionMessageResponse),
    events: timeline.events.map(toTaskExecutionEventResponse),
    isLive: timeline.isLive,
  };
}

function toTaskExecutionMessageResponse(message: TaskExecutionMessage): TaskExecutionMessage {
  return {
    id: message.id,
    taskId: message.taskId ?? null,
    stepId: message.stepId ?? null,
    role: message.role,
    content: sanitizeJsonValue(message.content ?? message.input ?? null),
    input: message.input ?? null,
    output: message.output ?? null,
    streamParts: sanitizeStreamParts(message.streamParts),
    usage: sanitizeUsage(message.usage),
    generationMetrics: message.generationMetrics,
    finishReason: message.finishReason ?? null,
    createdAt: message.createdAt instanceof Date ? message.createdAt : new Date(message.createdAt),
  };
}

function toTaskExecutionEventResponse(event: TaskExecutionEvent): TaskExecutionEvent {
  return toTaskExecutionStreamEvent(event);
}

export function toTaskExecutionStreamEvent(event: TaskExecutionEvent): TaskExecutionEvent {
  const task = normalizeTaskPayload(event.task);

  return {
    id: event.id,
    sequence: event.sequence,
    taskId: event.taskId,
    stepId: optionalString(event.stepId),
    stepName: optionalString(event.stepName),
    agentName: optionalString(event.agentName),
    source: event.source ?? 'task',
    kind: event.kind,
    type: event.type,
    status: event.status,
    error: optionalString(event.error),
    passed: typeof event.passed === 'boolean' ? event.passed : undefined,
    feedback: optionalString(event.feedback),
    attempt: optionalNumber(event.attempt),
    maxRetries: optionalNumber(event.maxRetries),
    allowedNextStepIds: Array.isArray(event.allowedNextStepIds)
      ? event.allowedNextStepIds.filter((stepId): stepId is string => typeof stepId === 'string')
      : undefined,
    task,
    createdAt: normalizeCreatedAt(event.createdAt),
  };
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function normalizeCreatedAt(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  return new Date().toISOString();
}

function normalizeTaskPayload(task: unknown): Record<string, unknown> | undefined {
  if (!task || typeof task !== 'object') return undefined;
  if ('createdAt' in task && 'type' in task && 'status' in task) {
    const mapped = toTaskResponse(task as TaskEntity);
    return {
      ...mapped,
      createdAt: mapped.createdAt instanceof Date ? mapped.createdAt.toISOString() : String(mapped.createdAt),
      updatedAt: mapped.updatedAt instanceof Date ? mapped.updatedAt.toISOString() : mapped.updatedAt ? String(mapped.updatedAt) : undefined,
    };
  }
  return undefined;
}

function sanitizeStreamParts(streamParts: TaskExecutionMessage['streamParts']): TaskExecutionMessage['streamParts'] {
  if (!Array.isArray(streamParts)) return null;

  return streamParts.map((part) => {
    if (!part || typeof part !== 'object') {
      return { type: 'unknown' };
    }

    const record = part as Record<string, unknown>;
    const type = typeof record.type === 'string' ? record.type : 'unknown';

    if (type === 'error') {
      return {
        type: 'error',
        message: extractErrorMessage(record.error),
      };
    }

    return sanitizeJsonValue(record) as { type: string };
  });
}

function sanitizeUsage(usage: TaskExecutionMessage['usage']): TaskExecutionMessage['usage'] {
  if (!usage || typeof usage !== 'object') return undefined;

  const record = usage as Record<string, unknown>;
  const sanitized: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(record)) {
    if (value === undefined) continue;
    if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean' || value === null) {
      sanitized[key] = value;
    }
  }

  return Object.keys(sanitized).length > 0 ? (sanitized as TaskExecutionMessage['usage']) : undefined;
}

function extractErrorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    if (typeof record.message === 'string') return record.message;
    try {
      return JSON.stringify(sanitizeJsonValue(record));
    } catch {
      return 'Model generation failed';
    }
  }
  return 'Model generation failed';
}

function sanitizeJsonValue(value: unknown): unknown {
  if (value === undefined) return null;
  if (value === null) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map((item) => sanitizeJsonValue(item));
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sanitized: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(record)) {
      if (nested === undefined) continue;
      sanitized[key] = sanitizeJsonValue(nested);
    }
    return sanitized;
  }
  return String(value);
}
