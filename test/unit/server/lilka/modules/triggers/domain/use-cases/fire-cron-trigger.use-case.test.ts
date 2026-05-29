import { describe, expect, it, mock } from 'bun:test';
import { FireCronTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-cron-trigger.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

const loggerStub = { info: () => {}, error: () => {}, debug: () => {} } as any;

describe('FireCronTriggerUseCase', () => {
  it('creates and executes a task for an active cron trigger', async () => {
    let createdInput: string | undefined;
    let executedTaskId: string | undefined;

    const useCase = new FireCronTriggerUseCase(
      loggerStub,
      {
        execute: async () => ({
          id: 'trigger-1',
          type: TriggerType.CRON,
          agencyId: 'agency-1',
          isActive: true,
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
    );

    await useCase.handle({
      subscriberId: 'trigger-1',
      cronExpression: '0 9 * * *',
    });

    expect(createdInput).toBe('Cron trigger fired: 0 9 * * *');
    expect(executedTaskId).toBe('task-1');
  });

  it('skips inactive or non cron triggers', async () => {
    const createAgencyTask = mock(async () => [{ id: 'task-1' }, null]);

    const useCase = new FireCronTriggerUseCase(
      loggerStub,
      {
        execute: async () => null,
      } as any,
      { createAgencyTask, executeSafely: mock(() => {}) } as any,
    );

    await useCase.handle({
      subscriberId: 'missing',
      cronExpression: '0 9 * * *',
    });

    expect(createAgencyTask).not.toHaveBeenCalled();
  });
});
