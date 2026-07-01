import { describe, expect, it } from 'bun:test';
import { TaskAbortRegistryService } from '@/server/lilka/tasks/domain/services/task-abort-registry.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskAbortRegistryService', () => {
  it('does not set a hard timeout by default', async () => {
    const service = new TaskAbortRegistryService(createPinoLoggerMock() as any);
    const controller = service.register('task-1');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(controller.signal.aborted).toBe(false);
    expect(service.isTimedOut('task-1')).toBe(false);
  });

  it('refreshTimeout extends the per-step budget without aborting immediately', async () => {
    const service = new TaskAbortRegistryService(createPinoLoggerMock() as any);
    const controller = service.register('task-1', 50);
    await new Promise((resolve) => setTimeout(resolve, 40));
    service.refreshTimeout('task-1', 50);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(controller.signal.aborted).toBe(false);
  });

  it('marks timed out tasks and aborts the controller', async () => {
    const service = new TaskAbortRegistryService(createPinoLoggerMock() as any);
    const controller = service.register('task-1', 20);
    await new Promise((resolve) => setTimeout(resolve, 35));
    expect(controller.signal.aborted).toBe(true);
    expect(service.isTimedOut('task-1')).toBe(true);
  });

  it('reports active registrations before abort', () => {
    const service = new TaskAbortRegistryService(createPinoLoggerMock() as any);
    service.register('task-1', 5_000);
    expect(service.isActive('task-1')).toBe(true);
    service.abort('task-1');
    expect(service.isActive('task-1')).toBe(false);
  });
});
