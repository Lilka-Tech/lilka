import { describe, expect, it } from 'bun:test';
import { TriggerRuntimeNotifierContract } from '@/server/lilka/triggers/domain/contracts/trigger-runtime-notifier.contract';
import { DeleteTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/delete-trigger.use-case';

const loggerStub = { info: () => {}, error: () => {}, debug: () => {}, warn: () => {} } as any;

describe('DeleteTriggerUseCase', () => {
  it('deletes a trigger and notifies runtime registration', async () => {
    let notifiedDeleted = false;
    const trigger = { id: 't-1' };

    const triggerRuntimeNotifier: TriggerRuntimeNotifierContract = {
      notifyCreated: () => {},
      notifyUpdated: () => {},
      notifyDeleted: () => {
        notifiedDeleted = true;
      },
    };

    const useCase = new DeleteTriggerUseCase(
      loggerStub,
      {
        findByProjectAndId: async () => trigger,
        remove: async () => trigger,
      } as any,
      triggerRuntimeNotifier,
    );

    const result = await useCase.execute('project-1', 't-1');
    expect(result).toBe(trigger as any);
    expect(notifiedDeleted).toBe(true);
  });

  it('returns null when trigger not found', async () => {
    let notifiedDeleted = false;

    const triggerRuntimeNotifier: TriggerRuntimeNotifierContract = {
      notifyCreated: () => {},
      notifyUpdated: () => {},
      notifyDeleted: () => {
        notifiedDeleted = true;
      },
    };

    const useCase = new DeleteTriggerUseCase(
      loggerStub,
      {
        findByProjectAndId: async () => null,
        remove: async () => null,
      } as any,
      triggerRuntimeNotifier,
    );

    const result = await useCase.execute('project-1', 'missing');
    expect(result).toBeNull();
    expect(notifiedDeleted).toBe(false);
  });
});
