import { describe, expect, it, mock } from 'bun:test';
import { BehaviorHookCronService } from '@/server/lilka/system-behaviors/application/services/behavior-hook-cron.service';
import { behaviorHookCronSubscriberId } from '@/shared/helpers/cron-schedule.helper';

const loggerStub = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any;

describe('BehaviorHookCronService', () => {
  it('registers cron jobs for enabled Cron hooks with an expression', async () => {
    const update = mock(() => {});
    const unregister = mock(() => {});
    const binding = {
      id: 'hook-1',
      event: 'Cron' as const,
      enabled: true,
      cronExpression: '0 9 * * *',
      timezone: 'America/Sao_Paulo',
    };
    const service = new BehaviorHookCronService(
      loggerStub,
      { find: async () => [binding], findOne: async () => null } as any,
      { update, unregister } as any,
    );

    service.syncBinding(binding);

    expect(update).toHaveBeenCalledWith({
      subscriberId: behaviorHookCronSubscriberId('hook-1'),
      cronExpression: '0 9 * * *',
      timezone: 'America/Sao_Paulo',
    });
    expect(unregister).not.toHaveBeenCalled();
  });

  it('unregisters cron jobs when hook is disabled or missing expression', () => {
    const update = mock(() => {});
    const unregister = mock(() => {});
    const service = new BehaviorHookCronService(
      loggerStub,
      { find: async () => [], findOne: async () => null } as any,
      { update, unregister } as any,
    );

    service.syncBinding({ id: 'hook-2', event: 'Cron', enabled: false, cronExpression: '0 9 * * *', timezone: null });
    service.syncBinding({ id: 'hook-3', event: 'Cron', enabled: true, cronExpression: null, timezone: null });

    expect(update).not.toHaveBeenCalled();
    expect(unregister).toHaveBeenCalledTimes(2);
  });

  it('executes hook handlers when cron tick fires', async () => {
    const execute = mock(async () => {});
    const binding = {
      id: 'hook-4',
      projectId: 'project-1',
      behaviorKey: 'memory-extraction' as const,
      event: 'Cron' as const,
      enabled: true,
      handlers: [{ type: 'agency', workflowMode: 'complex', prompt: 'run' }],
    };
    const service = new BehaviorHookCronService(
      loggerStub,
      { find: async () => [], findOne: async () => binding } as any,
      { update: () => {}, unregister: () => {} } as any,
      { resolve: async () => ({ enabled: true }) } as any,
      { execute } as any,
    );

    await service.handleTick({
      subscriberId: behaviorHookCronSubscriberId('hook-4'),
      cronExpression: '0 9 * * *',
    });

    expect(execute).toHaveBeenCalledWith(
      binding,
      binding.handlers[0],
      expect.objectContaining({
        hookEvent: 'Cron',
        projectId: 'project-1',
        cronExpression: '0 9 * * *',
      }),
    );
  });
});
