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

it('runs sync agency hooks with blocking execute', async () => {
  const executeSafely = mock(() => {});
  const execute = mock(async () => {});
  const createAgencyTask = mock(async () => [{ id: 'task-1' }, null] as const);
  const executor = new LifecycleHookExecutorService(
    createPinoLoggerMock() as any,
    { createAgencyTask, executeSafely, execute } as any,
    {
      resolve: async () => ({ agencyId: 'agency-1' }),
    } as any,
  );
  await executor.execute(binding as any, { type: 'agency', workflowMode: 'simple', stepIds: ['step-a'] }, { hookEvent: 'Stop', projectId: 'project-1' });
  expect(createAgencyTask).toHaveBeenCalled();
  expect(execute).toHaveBeenCalledWith('task-1');
  expect(executeSafely).not.toHaveBeenCalled();
});

it('runs async agency hooks with executeSafely', async () => {
  const executeSafely = mock(() => {});
  const execute = mock(async () => {});
  const createAgencyTask = mock(async () => [{ id: 'task-1' }, null] as const);
  const executor = new LifecycleHookExecutorService(
    createPinoLoggerMock() as any,
    { createAgencyTask, executeSafely, execute } as any,
    {
      resolve: async () => ({ agencyId: 'agency-1' }),
    } as any,
  );
  await executor.execute(binding as any, { type: 'agency', async: true }, { hookEvent: 'Stop', projectId: 'project-1' });
  expect(executeSafely).toHaveBeenCalledWith('task-1');
  expect(execute).not.toHaveBeenCalled();
});
