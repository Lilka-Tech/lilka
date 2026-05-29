import { describe, expect, it } from 'bun:test';
import { TriggerRuntimeNotifierContract } from '@/server/lilka/triggers/domain/contracts/trigger-runtime-notifier.contract';
import { ChangeTriggerStatusUseCase } from '@/server/lilka/triggers/domain/use-cases/change-trigger-status.use-case';

const loggerStub = { info: () => {}, error: () => {}, debug: () => {}, warn: () => {} } as any;

describe('ChangeTriggerStatusUseCase', () => {
  it('activates a trigger and notifies runtime registration', async () => {
    let updatePayload: any;
    let notifiedUpdated = false;
    const trigger = { id: 't-1', isActive: true };

    const triggerRuntimeNotifier: TriggerRuntimeNotifierContract = {
      notifyCreated: () => {},
      notifyUpdated: () => {
        notifiedUpdated = true;
      },
      notifyDeleted: () => {},
    };

    const useCase = new ChangeTriggerStatusUseCase(
      loggerStub,
      {
        update: async (data: any) => {
          updatePayload = data;
          return trigger;
        },
      } as any,
      triggerRuntimeNotifier,
      { execute: async () => trigger } as any,
    );

    await useCase.execute('t-1', true);
    expect(updatePayload).toEqual({ id: 't-1', isActive: true });
    expect(notifiedUpdated).toBe(true);
  });

  it('deactivates a trigger and notifies runtime registration', async () => {
    let updatePayload: any;
    let notifiedUpdated = false;
    const trigger = { id: 't-1', isActive: false };

    const triggerRuntimeNotifier: TriggerRuntimeNotifierContract = {
      notifyCreated: () => {},
      notifyUpdated: () => {
        notifiedUpdated = true;
      },
      notifyDeleted: () => {},
    };

    const useCase = new ChangeTriggerStatusUseCase(
      loggerStub,
      {
        update: async (data: any) => {
          updatePayload = data;
          return trigger;
        },
      } as any,
      triggerRuntimeNotifier,
      { execute: async () => trigger } as any,
    );

    await useCase.execute('t-1', false);
    expect(updatePayload).toEqual({ id: 't-1', isActive: false });
    expect(notifiedUpdated).toBe(true);
  });
});
