import { describe, expect, it } from 'bun:test';
import { ActivateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/activate-trigger.use-case';

const loggerStub = { info: () => {} } as any;

describe('ActivateTriggerUseCase', () => {
  it('activates a trigger and publishes update event', async () => {
    let updatePayload: any;
    let publishedEvent: string | undefined;
    const trigger = { id: 't-1', isActive: true };

    const useCase = new ActivateTriggerUseCase(
      loggerStub,
      {
        update: async (data: any) => {
          updatePayload = data;
          return trigger;
        },
      } as any,
      {
        publish: (event: string) => {
          publishedEvent = event;
        },
      } as any,
      { execute: async () => trigger } as any,
    );

    await useCase.execute('t-1');
    expect(updatePayload).toEqual({ id: 't-1', isActive: true });
    expect(publishedEvent).toBe('trigger.updated');
  });
});
