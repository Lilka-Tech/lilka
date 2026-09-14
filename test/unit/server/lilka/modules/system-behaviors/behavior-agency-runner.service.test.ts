import { describe, expect, it, mock } from 'bun:test';
import { BehaviorAgencyRunnerService } from '@/server/lilka/system-behaviors/application/services/behavior-agency-runner.service';

const logger = { warn: () => {}, error: () => {} } as never;

describe('BehaviorAgencyRunnerService', () => {
  it('awaits agency execution on SessionEnd even when handler is async', async () => {
    const execute = mock(async () => {});
    const executeSafely = mock(() => {});
    const service = new BehaviorAgencyRunnerService(
      logger,
      {
        createAgencyTask: async () => [{ id: 'task-1' }, null],
        execute,
        executeSafely,
      } as never,
      {
        resolve: async () => ({ agencyId: 'agency-1' }),
      } as never,
    );

    await service.run(
      { id: 'binding-1', projectId: 'project-1' } as never,
      'memory-extraction',
      { type: 'behavior', async: true },
      { hookEvent: 'SessionEnd', projectId: 'project-1', conversationId: 'conversation-1' },
    );

    expect(execute).toHaveBeenCalledWith('task-1');
    expect(executeSafely).not.toHaveBeenCalled();
  });

  it('runs async handlers in the background for non-SessionEnd events', async () => {
    const execute = mock(async () => {});
    const executeSafely = mock(() => {});
    const service = new BehaviorAgencyRunnerService(
      logger,
      {
        createAgencyTask: async () => [{ id: 'task-2' }, null],
        execute,
        executeSafely,
      } as never,
      {
        resolve: async () => ({ agencyId: 'agency-1' }),
      } as never,
    );

    await service.run(
      { id: 'binding-1', projectId: 'project-1' } as never,
      'memory-extraction',
      { type: 'behavior', async: true },
      { hookEvent: 'Stop', projectId: 'project-1' },
    );

    expect(executeSafely).toHaveBeenCalledWith('task-2');
    expect(execute).not.toHaveBeenCalled();
  });
});
