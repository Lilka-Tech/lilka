import { describe, expect, it, mock } from 'bun:test';
import { TaskLifecycleNotifierAdapter } from '@/server/lilka/tasks/outbound/adapters/task-lifecycle-notifier.adapter';

const createLogger = () =>
  ({
    debug: mock(() => {}),
    info: mock(() => {}),
    warn: mock(() => {}),
  }) as any;

describe('TaskLifecycleNotifierAdapter', () => {
  it('creates a notification when task completes', async () => {
    const logger = createLogger();
    const createNotification = { execute: mock(async () => ({ id: 'n-1' })) };
    const notifier = new TaskLifecycleNotifierAdapter(logger, createNotification as any);

    await notifier.notifyCompleted('task-1', null);

    expect(createNotification.execute).toHaveBeenCalled();
  });

  it('allows deployments without a notification handler', async () => {
    const logger = createLogger();
    const notifier = new TaskLifecycleNotifierAdapter(logger);

    await expect(notifier.notifyCompleted('task-1', null)).resolves.toBeUndefined();
  });

  it('does not fail on ordinary task updates', async () => {
    const logger = createLogger();
    const notifier = new TaskLifecycleNotifierAdapter(logger);

    await expect(notifier.notifyUpdated({ id: 'task-1' } as any)).resolves.toBeUndefined();
  });
});
