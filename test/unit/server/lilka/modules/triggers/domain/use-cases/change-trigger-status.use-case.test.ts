import { describe, expect, it } from 'bun:test';
import { TriggerRuntimeNotifierContract } from '@/server/lilka/triggers/domain/contracts/trigger-runtime-notifier.contract';
import { ChangeTriggerStatusUseCase } from '@/server/lilka/triggers/domain/use-cases/change-trigger-status.use-case';

const loggerStub = { info: () => {}, error: () => {}, debug: () => {}, warn: () => {} } as any;

describe('ChangeTriggerStatusUseCase', () => {
  it('activates a trigger and notifies runtime registration', async () => {
    let updatePayload: any;
    let notifiedUpdated = false;
    const trigger = { id: 't-1', isActive: true, type: 'cron', agentId: 'agent-1', cronExpression: '* * * * *' };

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
      { assertRunnable: async () => {} } as any,
    );

    await useCase.execute('p-1', 't-1', true);
    expect(updatePayload).toEqual({ projectId: 'p-1', id: 't-1', isActive: true });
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
      { assertRunnable: async () => {} } as any,
    );

    await useCase.execute('p-1', 't-1', false);
    expect(updatePayload).toEqual({ projectId: 'p-1', id: 't-1', isActive: false });
    expect(notifiedUpdated).toBe(true);
  });

  it('revalidates a trigger before activation', async () => {
    let updated = false;
    const useCase = new ChangeTriggerStatusUseCase(
      loggerStub,
      {
        update: async () => {
          updated = true;
        },
      } as any,
      { notifyCreated: () => {}, notifyUpdated: () => {}, notifyDeleted: () => {} },
      { execute: async () => ({ id: 't-1', projectId: 'p-1', isActive: false, type: 'cron', agentId: 'agent-1', cronExpression: '* * * * *' }) } as any,
      { assertRunnable: async () => Promise.reject(new Error('TRIGGER_TARGET_OUT_OF_SCOPE')) } as any,
    );

    await expect(useCase.execute('p-1', 't-1', true)).rejects.toThrow('TRIGGER_TARGET_OUT_OF_SCOPE');
    expect(updated).toBe(false);
  });
});
