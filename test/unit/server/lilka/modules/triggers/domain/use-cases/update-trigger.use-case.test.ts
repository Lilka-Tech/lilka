import { describe, expect, it } from 'bun:test';
import { UpdateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/update-trigger.use-case';

const loggerStub = { info: () => {} } as any;

describe('UpdateTriggerUseCase', () => {
  it('updates a trigger and publishes event', async () => {
    let publishedEvent: string | undefined;
    const updatedTrigger = { id: 't-1', filePattern: '.*\\.ts' };

    const useCase = new UpdateTriggerUseCase(
      loggerStub,
      {
        update: async () => updatedTrigger,
      } as any,
      {
        publish: (event: string) => {
          publishedEvent = event;
        },
      } as any,
    );

    const result = await useCase.execute({ id: 't-1', filePattern: '.*\\.ts' });
    expect(result).toBe(updatedTrigger as any);
    expect(publishedEvent).toBe('trigger.updated');
  });

  it('returns null when trigger not found', async () => {
    let publishedEvent: string | undefined;

    const useCase = new UpdateTriggerUseCase(
      loggerStub,
      {
        update: async () => null,
      } as any,
      {
        publish: (event: string) => {
          publishedEvent = event;
        },
      } as any,
    );

    const result = await useCase.execute({ id: 'missing' });
    expect(result).toBeNull();
    expect(publishedEvent).toBeUndefined();
  });
});
