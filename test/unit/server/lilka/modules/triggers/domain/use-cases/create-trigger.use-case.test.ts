import { describe, expect, it } from 'bun:test';
import { TriggerRuntimeNotifierContract } from '@/server/lilka/triggers/domain/contracts/trigger-runtime-notifier.contract';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

const loggerStub = { info: () => {}, error: () => {}, debug: () => {}, warn: () => {} } as any;

describe('CreateTriggerUseCase', () => {
  it('creates a trigger and notifies runtime registration', async () => {
    let savedData: any;
    let notifiedCreated = false;

    const triggerRuntimeNotifier: TriggerRuntimeNotifierContract = {
      notifyCreated: () => {
        notifiedCreated = true;
      },
      notifyUpdated: () => {},
      notifyDeleted: () => {},
    };

    const useCase = new CreateTriggerUseCase(
      loggerStub,
      {
        create: async (data: any) => {
          savedData = data;
          return { ...data, id: 't-1' };
        },
      } as any,
      triggerRuntimeNotifier,
      { assertTargets: async () => {} } as any,
    );

    const result = await useCase.execute({
      projectId: 'p-1',
      type: TriggerType.FILE_WATCH,
      folderPath: '/tmp/x',
      agencyId: 'a-1',
      isActive: true,
    });

    expect(savedData.folderPath).toBe('/tmp/x');
    expect(result.id).toBe('t-1');
    expect(notifiedCreated).toBe(true);
  });
});
