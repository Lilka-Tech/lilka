import { describe, expect, it } from 'bun:test';
import { DeleteTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/delete-trigger.use-case';

const loggerStub = { info: () => {} } as any;

describe('DeleteTriggerUseCase', () => {
  it('deletes a trigger and publishes event', async () => {
    let publishedEvent: string | undefined;
    const trigger = { id: 't-1' };

    const useCase = new DeleteTriggerUseCase(
      loggerStub,
      {
        remove: async () => trigger,
      } as any,
      {
        publish: (event: string) => {
          publishedEvent = event;
        },
      } as any,
    );

    const result = await useCase.execute('t-1');
    expect(result).toBe(trigger as any);
    expect(publishedEvent).toBe('trigger.deleted');
  });

  it('returns null when trigger not found', async () => {
    let publishedEvent: string | undefined;

    const useCase = new DeleteTriggerUseCase(
      loggerStub,
      {
        remove: async () => null,
      } as any,
      {
        publish: (event: string) => {
          publishedEvent = event;
        },
      } as any,
    );

    const result = await useCase.execute('missing');
    expect(result).toBeNull();
    expect(publishedEvent).toBeUndefined();
  });
});
