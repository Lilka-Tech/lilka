import { describe, expect, it } from 'bun:test';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

const loggerStub = { info: () => {}, error: () => {}, debug: () => {}, warn: () => {} } as any;

describe('CreateTriggerUseCase', () => {
  it('creates a trigger and notifies watchers', async () => {
    let savedData: any;
    let notifiedCreated = false;

    const useCase = new CreateTriggerUseCase(
      loggerStub,
      {
        create: async (data: any) => {
          savedData = data;
          return { ...data, id: 't-1' };
        },
      } as any,
      {
        notifyCreated: () => {
          notifiedCreated = true;
        },
      } as any,
    );

    const result = await useCase.execute({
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
