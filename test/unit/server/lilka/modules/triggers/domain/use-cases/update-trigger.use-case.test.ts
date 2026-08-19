import { describe, expect, it } from 'bun:test';
import { TriggerRuntimeNotifierContract } from '@/server/lilka/triggers/domain/contracts/trigger-runtime-notifier.contract';
import { UpdateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/update-trigger.use-case';

const loggerStub = { info: () => {}, error: () => {}, debug: () => {}, warn: () => {} } as any;

describe('UpdateTriggerUseCase', () => {
  it('updates a trigger and notifies runtime registration', async () => {
    let notifiedUpdated = false;
    const updatedTrigger = { id: 't-1', filePattern: '.*\\.ts' };

    const triggerRuntimeNotifier: TriggerRuntimeNotifierContract = {
      notifyCreated: () => {},
      notifyUpdated: () => {
        notifiedUpdated = true;
      },
      notifyDeleted: () => {},
    };

    const useCase = new UpdateTriggerUseCase(
      loggerStub,
      {
        findByProjectAndId: async () => ({ id: 't-1', projectId: 'p-1' }),
        update: async () => updatedTrigger,
      } as any,
      triggerRuntimeNotifier,
      { assertTargets: async () => {}, targetPatch: (data: unknown) => data } as any,
    );

    const result = await useCase.execute({ projectId: 'p-1', id: 't-1', filePattern: '.*\\.ts' });
    expect(result).toBe(updatedTrigger as any);
    expect(notifiedUpdated).toBe(true);
  });

  it('returns null when trigger not found', async () => {
    let notifiedUpdated = false;

    const triggerRuntimeNotifier: TriggerRuntimeNotifierContract = {
      notifyCreated: () => {},
      notifyUpdated: () => {
        notifiedUpdated = true;
      },
      notifyDeleted: () => {},
    };

    const useCase = new UpdateTriggerUseCase(
      loggerStub,
      {
        findByProjectAndId: async () => null,
        update: async () => null,
      } as any,
      triggerRuntimeNotifier,
      { assertTargets: async () => {}, targetPatch: (data: unknown) => data } as any,
    );

    const result = await useCase.execute({ projectId: 'p-1', id: 'missing' });
    expect(result).toBeNull();
    expect(notifiedUpdated).toBe(false);
  });
});
