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
      service.publish('task-1', { taskId: 'task-1', source: 'step', kind: 'step.completed', type: 'step-done' });
    }, 10);

    const first = await iterator.next();
    const second = await iterator.next();
    const third = await iterator.next();

    expect(first.value).toMatchObject({ sequence: 1, taskId: 'task-1', kind: 'step.started', type: 'step-start' });
    expect(second.value).toMatchObject({ sequence: 2, taskId: 'task-1', kind: 'task.completed', type: 'done' });
    expect(third.done).toBe(true);
  });

  it('replays buffered events for late subscribers from a sequence cursor', async () => {
    const service = new TaskLiveEventService(createPinoLoggerMock() as any);
    service.publish('task-1', { taskId: 'task-1', source: 'step', kind: 'step.started', type: 'step-start' });
    service.publish('task-1', { taskId: 'task-1', source: 'step', kind: 'step.completed', type: 'step-done' });
    service.publish('task-1', { taskId: 'task-1', source: 'task', kind: 'task.completed', type: 'done' });

    const events: unknown[] = [];
    for await (const event of service.subscribe('task-1', undefined, { fromSequence: 1 })) {
      events.push(event);
    }

    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ sequence: 2, type: 'step-done' });
    expect(events[1]).toMatchObject({ sequence: 3, type: 'done' });
  });

  it('multiplexes registered task events through a single agency subscription', async () => {
    const service = new TaskLiveEventService(createPinoLoggerMock() as any);
    service.registerTaskAgency('task-1', 'agency-1');
    const iterator = service.subscribeAgency('agency-1') as unknown as AsyncIterator<unknown>;

    setTimeout(() => {
      service.publish('task-1', { taskId: 'task-1', source: 'step', kind: 'step.started', type: 'step-start', stepId: 'step-1' });
    }, 10);

    const event = await iterator.next();
    expect(event.value).toMatchObject({ sequence: 1, taskId: 'task-1', type: 'step-start', stepId: 'step-1' });
    await iterator.return?.();
  });
});
