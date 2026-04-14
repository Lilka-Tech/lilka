import { describe, expect, it } from 'bun:test';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';

const loggerStub = { info: () => {} } as any;

describe('CreateTriggerUseCase', () => {
  it('creates a trigger and publishes event', async () => {
    let savedData: any;
    let publishedEvent: string | undefined;

    const useCase = new CreateTriggerUseCase(
      loggerStub,
      {
        create: async (data: any) => {
          savedData = data;
          return { ...data, id: 't-1' };
        },
      } as any,
      {
        publish: (event: string) => {
          publishedEvent = event;
        },
      } as any,
    );

    const result = await useCase.execute({
      type: 'file-watch',
      folderPath: '/tmp/x',
      agencyId: 'a-1',
      isActive: true,
    });

    expect(savedData.folderPath).toBe('/tmp/x');
    expect(result.id).toBe('t-1');
    expect(publishedEvent).toBe('trigger.created');
  });
});
