import { describe, expect, it } from 'bun:test';
import { DeactivateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/deactivate-trigger.use-case';

const loggerStub = { info: () => {} } as any;

describe('DeactivateTriggerUseCase', () => {
  it('deactivates a trigger and publishes update event', async () => {
    let updatePayload: any;
    let publishedEvent: string | undefined;
    const trigger = { id: 't-1', isActive: false };

    const useCase = new DeactivateTriggerUseCase(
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
    expect(updatePayload).toEqual({ id: 't-1', isActive: false });
    expect(publishedEvent).toBe('trigger.updated');
  });
});
