import { expect, it, mock } from 'bun:test';
import { LifecycleHookExecutorService } from '@/server/lilka/system-behaviors/application/services/lifecycle-hook-executor.service';
import { createPinoLoggerMock } from '../../../../../utils/logger.mock';

const binding = {
  id: 'hook-1',
  projectId: 'project-1',
  behaviorKey: 'memory-extraction' as const,
  event: 'Stop' as const,
  kind: 'native' as const,
  name: 'Stop',
  description: '',
  enabled: true,
  handlers: [],
};

it('runs behavior handlers through the agency runner', async () => {
  const run = mock(async () => {});
  const executor = new LifecycleHookExecutorService(createPinoLoggerMock() as any, { run } as any);
  await executor.execute(binding as any, { type: 'behavior', async: true }, { hookEvent: 'Stop', projectId: 'project-1' });
  expect(run).toHaveBeenCalled();
});

it('delegates session-context commands to the command executor', async () => {
  const execute = mock(async () => {});
  const executor = new LifecycleHookExecutorService(createPinoLoggerMock() as any, undefined, { execute } as any);
  await executor.execute(
    { ...binding, behaviorKey: 'session-context' } as any,
    { type: 'command', command: '@lilka/session-context' },
    { hookEvent: 'SessionStart', projectId: 'project-1' },
  );
  expect(execute).toHaveBeenCalled();
});

it('ignores legacy agency handlers', async () => {
  const run = mock(async () => {});
  const executor = new LifecycleHookExecutorService(createPinoLoggerMock() as any, { run } as any);
  await executor.execute(binding as any, { type: 'agency', workflowMode: 'simple', stepIds: ['step-a'] }, { hookEvent: 'Stop', projectId: 'project-1' });
  expect(run).not.toHaveBeenCalled();
});
