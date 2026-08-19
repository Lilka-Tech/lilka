import { describe, expect, it, mock } from 'bun:test';
import type { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TriggerRuntimeRegistrationAdapter } from '@/server/lilka/triggers/outbound/adapters/trigger-runtime-registration.adapter';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TriggerRuntimeRegistrationAdapter', () => {
  const fileWatchTrigger = {
    id: 't-file',
    type: TriggerType.FILE_WATCH,
    folderPath: '/tmp/project',
    filePattern: '\\.ts$',
    watchForAdditions: true,
    watchForModifications: false,
    cronExpression: null,
    timezone: null,
    isActive: true,
  } as TriggerEntity;

  const cronTrigger = {
    id: 't-cron',
    type: TriggerType.CRON,
    folderPath: null,
    cronExpression: '0 9 * * *',
    timezone: 'UTC',
    isActive: true,
  } as TriggerEntity;

  const createAdapter = () => {
    const watchRegistry = {
      register: mock(() => {}),
      update: mock(() => {}),
      unregister: mock(() => {}),
    };
    const cronRegistry = {
      register: mock(() => {}),
      update: mock(() => {}),
      unregister: mock(() => {}),
    };
    const idleTimerRegistry = {
      register: mock(() => {}),
      unregister: mock(() => {}),
    };

    const adapter = new TriggerRuntimeRegistrationAdapter(
      createPinoLoggerMock() as any,
      { findAllOwned: async () => [fileWatchTrigger, cronTrigger] } as any,
      watchRegistry as any,
      cronRegistry as any,
      idleTimerRegistry as any,
      { assertRunnable: async () => {} } as any,
    );

    return { adapter, watchRegistry, cronRegistry, idleTimerRegistry };
  };

  it('syncs active triggers on bootstrap', async () => {
    const { adapter, watchRegistry, cronRegistry } = createAdapter();

    await adapter.syncRuntime();

    expect(watchRegistry.register).toHaveBeenCalledWith({
      subscriberId: 't-file',
      folderPath: '/tmp/project',
      filePattern: '\\.ts$',
      watchForAdditions: true,
      watchForModifications: false,
    });
    expect(cronRegistry.register).toHaveBeenCalledWith({
      subscriberId: 't-cron',
      cronExpression: '0 9 * * *',
      timezone: 'UTC',
    });
  });

  it('registers active triggers on create notification', () => {
    const { adapter, watchRegistry, cronRegistry } = createAdapter();

    adapter.notifyCreated(fileWatchTrigger);
    adapter.notifyCreated(cronTrigger);

    expect(watchRegistry.register).toHaveBeenCalledTimes(1);
    expect(cronRegistry.register).toHaveBeenCalledTimes(1);
  });

  it('ignores inactive triggers on create notification', () => {
    const { adapter, watchRegistry, cronRegistry } = createAdapter();

    adapter.notifyCreated({ ...fileWatchTrigger, isActive: false });

    expect(watchRegistry.register).not.toHaveBeenCalled();
    expect(cronRegistry.register).not.toHaveBeenCalled();
  });

  it('updates active file-watch triggers without unregistering the previous watch first', () => {
    const { adapter, watchRegistry, cronRegistry } = createAdapter();

    adapter.notifyUpdated(fileWatchTrigger);

    expect(watchRegistry.unregister).not.toHaveBeenCalled();
    expect(cronRegistry.unregister).toHaveBeenCalledWith('t-file');
    expect(watchRegistry.update).toHaveBeenCalledWith({
      subscriberId: 't-file',
      folderPath: '/tmp/project',
      filePattern: '\\.ts$',
      watchForAdditions: true,
      watchForModifications: false,
    });
  });

  it('does not unregister a file-watch trigger when update validation fails', () => {
    const { adapter, watchRegistry, cronRegistry } = createAdapter();
    watchRegistry.update.mockImplementation(() => {
      throw new Error('invalid pattern');
    });

    expect(() => adapter.notifyUpdated(fileWatchTrigger)).toThrow('invalid pattern');

    expect(watchRegistry.unregister).not.toHaveBeenCalled();
    expect(cronRegistry.unregister).toHaveBeenCalledWith('t-file');
  });

  it('unregisters inactive triggers on update notification', () => {
    const { adapter, watchRegistry, cronRegistry } = createAdapter();

    adapter.notifyUpdated({ ...cronTrigger, isActive: false });

    expect(watchRegistry.unregister).toHaveBeenCalledWith('t-cron');
    expect(cronRegistry.unregister).toHaveBeenCalledWith('t-cron');
    expect(cronRegistry.register).not.toHaveBeenCalled();
  });

  it('updates active cron triggers through the cron registry update path', () => {
    const { adapter, watchRegistry, cronRegistry } = createAdapter();

    adapter.notifyUpdated(cronTrigger);

    expect(watchRegistry.unregister).toHaveBeenCalledWith('t-cron');
    expect(cronRegistry.unregister).not.toHaveBeenCalled();
    expect(cronRegistry.update).toHaveBeenCalledWith({
      subscriberId: 't-cron',
      cronExpression: '0 9 * * *',
      timezone: 'UTC',
    });
  });

  it('unregisters both registries on delete notification', () => {
    const { adapter, watchRegistry, cronRegistry } = createAdapter();

    adapter.notifyDeleted(cronTrigger);

    expect(watchRegistry.unregister).toHaveBeenCalledWith('t-cron');
    expect(cronRegistry.unregister).toHaveBeenCalledWith('t-cron');
  });
});
