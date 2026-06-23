import { describe, expect, it } from 'bun:test';
import { TaskExecutionEventSchema } from '@/server/lilka/tasks/domain/dtos/task-execution.dto';
import { toTaskExecutionStreamEvent } from '@/server/lilka/tasks/inbound/mappers/task-execution-timeline.mapper';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';

describe('toTaskExecutionStreamEvent', () => {
  it('sanitizes null optional fields and Date createdAt for subscription output', () => {
    const sanitized = toTaskExecutionStreamEvent({
      id: 'event-1',
      sequence: 1,
      taskId: 'task-1',
      source: 'step',
      kind: 'step.failed',
      type: 'error',
      stepId: null as unknown as string,
      agentName: null as unknown as string,
      error: null as unknown as string,
      feedback: null as unknown as string,
      attempt: null as unknown as number,
      createdAt: new Date('2026-01-01T00:00:00.000Z') as unknown as string,
    });

    const parsed = TaskExecutionEventSchema.safeParse(sanitized);
    expect(parsed.success).toBe(true);
    expect(sanitized.stepId).toBeUndefined();
    expect(sanitized.error).toBeUndefined();
    expect(sanitized.createdAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('maps nested task entities to task responses', () => {
    const sanitized = toTaskExecutionStreamEvent({
      id: 'event-2',
      sequence: 2,
      taskId: 'task-1',
      source: 'task',
      kind: 'task.updated',
      type: 'task-updated',
      status: TaskStatus.RUNNING,
      task: {
        id: 'task-1',
        type: TaskType.AGENCY,
        status: TaskStatus.RUNNING,
        input: 'hello',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:01.000Z'),
      } as never,
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    const parsed = TaskExecutionEventSchema.safeParse(sanitized);
    expect(parsed.success).toBe(true);
    expect(sanitized.task).toMatchObject({ id: 'task-1', status: TaskStatus.RUNNING });
  });
});
