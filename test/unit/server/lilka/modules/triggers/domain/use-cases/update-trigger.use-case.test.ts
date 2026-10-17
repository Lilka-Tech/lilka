import { describe, expect, it } from 'bun:test';
import { TriggerRuntimeNotifierContract } from '@/server/lilka/triggers/domain/contracts/trigger-runtime-notifier.contract';
import { UpdateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/update-trigger.use-case';

const loggerStub = { info: () => {}, error: () => {}, debug: () => {}, warn: () => {} } as any;

describe('UpdateTriggerUseCase', () => {
  it('rejects blank names before changing storage or runtime and trims valid names', async () => {
    const writes: unknown[] = [];
    const notifications: unknown[] = [];
    const useCase = new UpdateTriggerUseCase(
      loggerStub,
      {
        findAllByProject: async () => [],
        findByProjectAndId: async () => ({ id: 't-1', projectId: 'p-1', name: 'Original', type: 'cron', agentId: 'agent-1', cronExpression: '* * * * *' }),
        update: async (data: unknown) => {
          writes.push(data);
          return data;
        },
      } as any,
      { notifyUpdated: (data: unknown) => notifications.push(data) } as any,
      { assertTargets: async () => {} } as any,
    );
    for (const name of ['', ' ', '\t\n', null])
      await expect(useCase.execute({ id: 't-1', projectId: 'p-1', name })).rejects.toThrow('Nome do trigger não pode ser vazio');
    expect(writes).toEqual([]);
    expect(notifications).toEqual([]);
    await useCase.execute({ id: 't-1', projectId: 'p-1', name: ' Renamed ' });
    expect(writes).toEqual([{ id: 't-1', projectId: 'p-1', name: 'Renamed' }]);
    expect(notifications).toEqual(writes);
  });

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
        findAllByProject: async () => [],
        findByProjectAndId: async () => ({ id: 't-1', projectId: 'p-1', type: 'cron', agentId: 'agent-1', cronExpression: '* * * * *' }),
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
        findAllByProject: async () => [],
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

it('keeps storage and scheduler unchanged on a name collision in the owning project', async () => {
  const effects: unknown[] = [];
  const useCase = new UpdateTriggerUseCase(
    loggerStub,
    {
      findByProjectAndId: async () => ({ id: 'current', projectId: 'p-1', name: 'Original', type: 'cron', agentId: 'agent-1', cronExpression: '* * * * *' }),
      findAllByProject: async (id: string) => {
        expect(id).toBe('p-1');
        return [{ id: 'other', name: 'Taken' }];
      },
      update: async (data: unknown) => {
        effects.push(data);
        return data;
      },
    } as any,
    { notifyUpdated: (data: unknown) => effects.push(data) } as any,
    { assertTargets: async () => {} } as any,
  );
  await expect(useCase.execute({ id: 'current', projectId: 'p-1', name: ' TAKEN ', isActive: false })).rejects.toThrow('already exists');
  expect(effects).toEqual([]);
});
