import { describe, expect, it } from 'bun:test';
import { TaskExecutionEventSchema } from '@/server/lilka/tasks/domain/dtos/task-execution.dto';
import { TaskExecutionEventMapper } from '@/server/lilka/tasks/domain/services/task-execution-event-mapper.service';

describe('TaskExecutionEventMapper', () => {
  const mapper = new TaskExecutionEventMapper();

  it('maps only structural step lifecycle events', () => {
    expect(mapper.stepStarted('task-1', { id: 'step-1', name: 'Draft' } as any, 1)).toMatchObject({
      source: 'step',
      kind: 'step.started',
      type: 'step-start',
      taskId: 'task-1',
      stepId: 'step-1',
      stepName: 'Draft',
      attempt: 1,
    });
    expect(mapper.stepCompleted('task-1', { id: 'step-1', name: 'Draft' } as any, 1)).toMatchObject({
      source: 'step',
      kind: 'step.completed',
      type: 'step-done',
      taskId: 'task-1',
      stepId: 'step-1',
    });
  });

  it('keeps subscription event schema compatible with message stream chunks', () => {
    expect(
      TaskExecutionEventSchema.safeParse({
        id: 'event-1',
        sequence: 1,
        taskId: 'task-1',
        stepId: 'step-1',
        source: 'message',
        kind: 'message.chunk',
        type: 'text-delta',
        createdAt: new Date().toISOString(),
      }).success,
    ).toBe(true);
  });
});
