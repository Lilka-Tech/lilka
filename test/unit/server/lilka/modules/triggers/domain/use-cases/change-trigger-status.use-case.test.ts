import { describe, expect, it } from 'bun:test';
import { ChangeTriggerStatusUseCase } from '@/server/lilka/triggers/domain/use-cases/change-trigger-status.use-case';

const loggerStub = { info: () => {}, error: () => {} } as any;

describe('ChangeTriggerStatusUseCase', () => {
  it('activates a trigger and publishes update event', async () => {
    let updatePayload: any;
    let publishedEvent: string | undefined;
    const trigger = { id: 't-1', isActive: true };

    const useCase = new ChangeTriggerStatusUseCase(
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

    await useCase.execute('t-1', true);
    expect(updatePayload).toEqual({ id: 't-1', isActive: true });
    expect(publishedEvent).toBe('trigger.updated');
  });

  it('deactivates a trigger and publishes update event', async () => {
    let updatePayload: any;
    let publishedEvent: string | undefined;
    const trigger = { id: 't-1', isActive: false };

    const useCase = new ChangeTriggerStatusUseCase(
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

    await useCase.execute('t-1', false);
    expect(updatePayload).toEqual({ id: 't-1', isActive: false });
    expect(publishedEvent).toBe('trigger.updated');
  });
});
