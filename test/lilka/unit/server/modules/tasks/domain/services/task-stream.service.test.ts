import { describe, expect, it } from 'bun:test';
import { TaskStreamService } from '@/server/modules/lilka/tasks/domain/services/task-stream.service';

describe('TaskStreamService', () => {
  it('publishes and subscribes to task updates', async () => {
    const service = new TaskStreamService();
    const task = { id: 't-1', status: 'running' } as any;

    const iterator = service.subscribe();

    setTimeout(() => service.publish(task), 10);

    const { value } = await (iterator as any).next();
    expect((value as any).id).toBe('t-1');
  });
});
