import { describe, expect, it } from 'bun:test';
import { TaskLiveEventService } from '@/server/lilka/tasks/domain/services/task-live-event.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskLiveEventService', () => {
  it('adds envelope metadata and closes subscriptions on task terminal events', async () => {
    const service = new TaskLiveEventService(createPinoLoggerMock() as any);
    const iterator = service.subscribe('task-1') as unknown as AsyncIterator<unknown>;

    setTimeout(() => {
      service.publish('task-1', { taskId: 'task-1', source: 'step', kind: 'step.started', type: 'step-start' });
      service.publish('task-1', { taskId: 'task-1', source: 'task', kind: 'task.completed', type: 'done' });
      service.publish('task-1', { taskId: 'task-1', source: 'message', kind: 'step.message.delta', type: 'text-delta', text: 'late' });
    }, 10);

    const first = await iterator.next();
    const second = await iterator.next();
    const third = await iterator.next();

    expect(first.value).toMatchObject({ sequence: 1, taskId: 'task-1', kind: 'step.started', type: 'step-start' });
    expect(second.value).toMatchObject({ sequence: 2, taskId: 'task-1', kind: 'task.completed', type: 'done' });
    expect(third.done).toBe(true);
  });
});
