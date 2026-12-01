import { describe, expect, it } from 'bun:test';
import { TriggerRuntimeNotifierContract } from '@/server/lilka/triggers/domain/contracts/trigger-runtime-notifier.contract';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

const loggerStub = { info: () => {}, error: () => {}, debug: () => {}, warn: () => {} } as any;

describe('CreateTriggerUseCase', () => {
  it('rejects an explicitly blank name but preserves automatic naming when omitted', async () => {
    const writes: any[] = [];
    const notifications: unknown[] = [];
    const useCase = new CreateTriggerUseCase(
      loggerStub,
      {
        findAllByProject: async () => [],
        create: async (data: unknown) => {
          writes.push(data);
          return data;
        },
      } as any,
      { notifyCreated: (data: unknown) => notifications.push(data) } as any,
      { assertTargets: async () => {} } as any,
    );
    for (const name of ['', ' ', '\t\n'])
      await expect(useCase.execute({ projectId: 'p-1', type: TriggerType.CRON, agentId: 'agent-1', cronExpression: '0 0 1 1 *', name })).rejects.toThrow(
        'Nome do trigger não pode ser vazio',
      );
    expect(writes).toEqual([]);
    expect(notifications).toEqual([]);
    await useCase.execute({ projectId: 'p-1', type: TriggerType.CRON, agentId: 'agent-1', cronExpression: '0 0 1 1 *' });
    expect(writes[0].name).toBe('Cron trigger');
    expect(notifications).toEqual(writes);
  });

  it('creates a trigger and notifies runtime registration', async () => {
    let savedData: any;
    let notifiedCreated = false;

    const triggerRuntimeNotifier: TriggerRuntimeNotifierContract = {
      notifyCreated: () => {
        notifiedCreated = true;
      },
      notifyUpdated: () => {},
      notifyDeleted: () => {},
    };

    const useCase = new CreateTriggerUseCase(
      loggerStub,
      {
        findAllByProject: async () => [],
        create: async (data: any) => {
          savedData = data;
          return { ...data, id: 't-1' };
        },
      } as any,
      triggerRuntimeNotifier,
      { assertTargets: async () => {} } as any,
    );

    const result = await useCase.execute({
      projectId: 'p-1',
      type: TriggerType.FILE_WATCH,
      folderPath: '/tmp/x',
      agencyId: 'a-1',
      isActive: true,
    });

    expect(savedData.folderPath).toBe('/tmp/x');
    expect(result.id).toBe('t-1');
    expect(notifiedCreated).toBe(true);
  });
});

it('rejects an explicit collision and allocates a distinct omitted default before notifying', async () => {
  const writes: any[] = [];
  const notifications: unknown[] = [];
  const useCase = new CreateTriggerUseCase(
    loggerStub,
    {
      findAllByProject: async (id: string) => {
        expect(id).toBe('p-1');
        return [{ id: 'old', name: 'Cron trigger' }];
      },
      create: async (data: any) => {
        writes.push(data);
        return data;
      },
    } as any,
    { notifyCreated: (data: unknown) => notifications.push(data) } as any,
    { assertTargets: async () => {} } as any,
  );
  await expect(
    useCase.execute({ projectId: 'p-1', type: TriggerType.CRON, agentId: 'agent-1', cronExpression: '0 9 * * *', name: ' cron TRIGGER ', isActive: true }),
  ).rejects.toThrow('already exists');
  expect(writes).toEqual([]);
  expect(notifications).toEqual([]);
  await useCase.execute({ projectId: 'p-1', type: TriggerType.CRON, agentId: 'agent-1', cronExpression: '0 9 * * *', isActive: false });
  expect(writes[0].name).toBe('Cron trigger 2');
  expect(notifications).toEqual(writes);
});
