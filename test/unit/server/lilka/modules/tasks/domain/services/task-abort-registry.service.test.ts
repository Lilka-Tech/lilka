import { describe, expect, it } from 'bun:test';
import { TaskAbortRegistryService } from '@/server/lilka/tasks/domain/services/task-abort-registry.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskAbortRegistryService', () => {
  it('aborts registered tasks when the hard timeout elapses', async () => {
    const service = new TaskAbortRegistryService(createPinoLoggerMock() as any);
    const controller = service.register('task-1', 5);

    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(controller.signal.aborted).toBe(true);
    expect(service.isTimedOut('task-1')).toBe(true);

    service.unregister('task-1');
  });

  it('clears timeout registration on unregister', async () => {
    const service = new TaskAbortRegistryService(createPinoLoggerMock() as any);
    const controller = service.register('task-1', 5);

    service.unregister('task-1');
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(controller.signal.aborted).toBe(false);
    expect(service.isTimedOut('task-1')).toBe(false);
  });
});
