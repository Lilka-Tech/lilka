import { describe, expect, it } from 'bun:test';
import { TaskLiveEventService } from '@/server/lilka/tasks/domain/services/task-live-event.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskLiveEventService', () => {
  it('adds envelope metadata and keeps subscriptions open for retries after terminal events', async () => {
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
    expect(third.value).toMatchObject({ sequence: 3, type: 'step-done' });
    await iterator.return?.();
  });

  it('replays buffered events for late subscribers from a sequence cursor', async () => {
    const service = new TaskLiveEventService(createPinoLoggerMock() as any);
    service.publish('task-1', { taskId: 'task-1', source: 'step', kind: 'step.started', type: 'step-start' });
    service.publish('task-1', { taskId: 'task-1', source: 'step', kind: 'step.completed', type: 'step-done' });
    service.publish('task-1', { taskId: 'task-1', source: 'task', kind: 'task.completed', type: 'done' });

    const iterator = service.subscribe('task-1', undefined, { fromSequence: 1 })[Symbol.asyncIterator]();
    const events = [(await iterator.next()).value, (await iterator.next()).value];
    await iterator.return?.();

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

  it('does not lose live events published while replay is being drained', async () => {
    const service = new TaskLiveEventService(createPinoLoggerMock() as any);
    service.publish('task-race', { taskId: 'task-race', source: 'step', kind: 'step.started', type: 'step-start' });
    const iterator = service.subscribe('task-race') as unknown as AsyncIterator<Record<string, unknown>>;

    expect((await iterator.next()).value).toMatchObject({ sequence: 1, type: 'step-start' });
    service.publish('task-race', { taskId: 'task-race', source: 'step', kind: 'step.completed', type: 'step-done' });
    expect((await iterator.next()).value).toMatchObject({ sequence: 2, type: 'step-done' });
    await iterator.return?.();
  });

  it('releases the task-to-agency association together with the task buffer', () => {
    const service = new TaskLiveEventService(createPinoLoggerMock() as any);
    service.registerTaskAgency('task-released', 'agency-1');

    expect((service as any).taskAgencies.size).toBe(1);
    service.releaseTask('task-released');

    expect((service as any).taskAgencies.size).toBe(0);
  });
});
