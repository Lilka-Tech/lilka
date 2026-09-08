import { describe, expect, it, mock } from 'bun:test';
import { FireFileWatchTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-file-watch-trigger.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

const loggerStub = { info: () => {}, error: () => {}, debug: () => {}, warn: () => {} } as any;

describe('FireFileWatchTriggerUseCase', () => {
  it('creates and executes a task for an active file-watch trigger', async () => {
    let createdInput: string | undefined;
    let executedTaskId: string | undefined;

    const useCase = new FireFileWatchTriggerUseCase(
      loggerStub,
      {
        findRunnableById: async () => ({
          id: 'trigger-1',
          projectId: 'project-1',
          type: TriggerType.FILE_WATCH,
          agencyId: 'agency-1',
          isActive: true,
          folderPath: '/tmp/project',
        }),
      } as any,
      {
        createAgencyTask: async (_agencyId: string, input: string) => {
          createdInput = input;
          return [{ id: 'task-1' }, null];
        },
        executeSafely: (taskId: string) => {
          executedTaskId = taskId;
        },
      } as any,
      { assertRunnable: async () => {} } as any,
    );

    await useCase.handle({
      subscriberId: 'trigger-1',
      filePath: '/tmp/project/index.ts',
      event: 'add',
    });

    expect(createdInput).toBe('File added: /tmp/project/index.ts');
    expect(executedTaskId).toBe('task-1');
  });

  it('skips inactive or non file-watch triggers', async () => {
    const createAgencyTask = mock(async () => [{ id: 'task-1' }, null]);

    const useCase = new FireFileWatchTriggerUseCase(
      loggerStub,
      {
        findRunnableById: async () => ({
          id: 'trigger-1',
          type: TriggerType.FILE_WATCH,
          agencyId: 'agency-1',
          isActive: false,
        }),
      } as any,
      { createAgencyTask, executeSafely: mock(() => {}) } as any,
      { assertRunnable: async () => {} } as any,
    );

    await useCase.handle({
      subscriberId: 'trigger-1',
      filePath: '/tmp/project/index.ts',
      event: 'change',
    });

    expect(createAgencyTask).not.toHaveBeenCalled();
  });

  it('revalidates ownership and skips a stale unlinked target', async () => {
    const createAgencyTask = mock(async () => [{ id: 'task-1' }, null]);
    const useCase = new FireFileWatchTriggerUseCase(
      loggerStub,
      {
        findRunnableById: async () => ({
          id: 'trigger-1',
          projectId: 'project-1',
          type: TriggerType.FILE_WATCH,
          agencyId: 'unlinked-agency',
          isActive: true,
          folderPath: '/tmp/project',
        }),
      } as any,
      { createAgencyTask, executeSafely: mock(() => {}) } as any,
      { assertRunnable: async () => Promise.reject(new Error('TRIGGER_TARGET_OUT_OF_SCOPE')) } as any,
    );

    await useCase.handle({ subscriberId: 'trigger-1', filePath: '/tmp/project/index.ts', event: 'change' });
    expect(createAgencyTask).not.toHaveBeenCalled();
  });
});
