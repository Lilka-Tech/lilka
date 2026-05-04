import { describe, expect, it } from 'bun:test';
import { TaskStreamService } from '@/server/lilka/tasks/domain/services/task-stream.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskStreamService', () => {
  it('publishes and subscribes to task updates', async () => {
    const service = new TaskStreamService(createPinoLoggerMock() as any);
    const task = { id: 't-1', status: 'running', agencyId: 'agency-a' } as any;

    const iterator = service.subscribe({ agencyId: 'agency-a' });

    setTimeout(() => service.publish(task), 10);

    const { value } = await (iterator as any).next();
    expect((value as any).id).toBe('t-1');
  });

  it('filters task updates by agency id', async () => {
    const service = new TaskStreamService(createPinoLoggerMock() as any);
    const iterator = service.subscribe({ agencyId: 'agency-a' });

    setTimeout(() => {
      service.publish({ id: 't-other', status: 'running', agencyId: 'agency-b' } as any);
      service.publish({ id: 't-match', status: 'running', agencyId: 'agency-a' } as any);
    }, 10);

    const { value } = await (iterator as any).next();
    expect((value as any).id).toBe('t-match');
  });

  it('filters task updates by visible task ids', async () => {
    const service = new TaskStreamService(createPinoLoggerMock() as any);
    const iterator = service.subscribe({ agencyId: 'agency-a', taskIds: ['t-visible'] });

    setTimeout(() => {
      service.publish({ id: 't-hidden', status: 'running', agencyId: 'agency-a' } as any);
      service.publish({ id: 't-visible', status: 'completed', agencyId: 'agency-a' } as any);
    }, 10);

    const { value } = await (iterator as any).next();
    expect((value as any).id).toBe('t-visible');
  });

  it('closes progress subscriptions after terminal chunks', async () => {
    const service = new TaskStreamService(createPinoLoggerMock() as any);
    const iterator = service.subscribeToProgress('t-1');

    setTimeout(() => {
      service.publishChunk({ taskId: 't-1', type: 'text-delta', text: 'partial' });
      service.publishChunk({ taskId: 't-1', type: 'done' });
      service.publishChunk({ taskId: 't-1', type: 'text-delta', text: 'late' });
    }, 10);

    const first = await (iterator as any).next();
    const second = await (iterator as any).next();
    const terminal = await (iterator as any).next();

    expect(first.value.type).toBe('text-delta');
    expect(second.value.type).toBe('done');
    expect(terminal.done).toBe(true);
  });
});
