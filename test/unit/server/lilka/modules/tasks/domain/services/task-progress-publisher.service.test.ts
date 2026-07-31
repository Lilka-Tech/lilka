import { describe, expect, it } from 'bun:test';
import { TaskExecutionEventMapper } from '@/server/lilka/tasks/domain/services/task-execution-event-mapper.service';
import { TaskProgressPublisher } from '@/server/lilka/tasks/domain/services/task-progress-publisher.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const step = { id: 'step-1', name: 'Plan', agent: null } as any;

describe('TaskProgressPublisher', () => {
  it('persists a progress event before making it visible live', async () => {
    const order: string[] = [];
    const publisher = new TaskProgressPublisher(
      { publish: () => order.push('live') } as any,
      new TaskExecutionEventMapper(),
      { appendTaskEvent: async () => order.push('durable') } as any,
      createPinoLoggerMock() as any,
    );

    await publisher.publishStepStart('task-1', step, 1);

    expect(order).toEqual(['durable', 'live']);
  });

  it('does not publish live state when durable persistence fails', async () => {
    const liveEvents: unknown[] = [];
    const publisher = new TaskProgressPublisher(
      { publish: (_taskId: string, event: unknown) => liveEvents.push(event) } as any,
      new TaskExecutionEventMapper(),
      {
        appendTaskEvent: async () => {
          throw new Error('disk unavailable');
        },
      } as any,
      createPinoLoggerMock() as any,
    );

    expect(publisher.publishStepStart('task-1', step, 1)).rejects.toThrow('disk unavailable');
    expect(liveEvents).toHaveLength(0);
  });
});
