import { describe, expect, it, mock } from 'bun:test';
import { TaskLifecycleNotifierAdapter } from '@/server/lilka/tasks/outbound/adapters/task-lifecycle-notifier.adapter';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';

const createLogger = () =>
  ({
    debug: mock(() => {}),
    info: mock(() => {}),
    warn: mock(() => {}),
  }) as any;

describe('TaskLifecycleNotifierAdapter', () => {
  it('does not copy private curator output to the general notification surface', async () => {
    const createNotification = { execute: mock(async () => ({ id: 'private-notice' })) };
    const notifier = new TaskLifecycleNotifierAdapter(
      createLogger(),
      createNotification as any,
      {
        findById: async () => ({
          id: 'curator',
          agencyId: 'agency',
          agency: { name: 'Chronicle Curation' },
          output: 'private-screen-evidence',
          triggerExecution: { curation: { batchId: 'batch' } },
        }),
      } as any,
    );
    await notifier.notifyCompleted('curator', 'agency');
    expect(createNotification.execute.mock.calls[0]?.[0].description).toBeNull();
    expect(JSON.stringify(createNotification.execute.mock.calls)).not.toContain('private-screen-evidence');
  });
  it('creates a task notification when a non-agency task completes', async () => {
    const logger = createLogger();
    const createNotification = { execute: mock(async () => ({ id: 'n-1' })) };
    const notifier = new TaskLifecycleNotifierAdapter(logger, createNotification as any);

    await notifier.notifyCompleted('task-1', null);

    expect(createNotification.execute).toHaveBeenCalledWith({
      type: NotificationType.TASK_COMPLETED,
      title: 'Task concluída',
      metadata: { taskId: 'task-1' },
    });
  });

  it('creates an agency completion notification with output summary', async () => {
    const logger = createLogger();
    const createNotification = { execute: mock(async () => ({ id: 'n-2' })) };
    const taskRepository = {
      findById: mock(async () => ({
        id: 'task-2',
        agencyId: 'agency-1',
        output: 'Summary of findings from the research agency run.',
        agency: { name: 'Research Agency' },
      })),
    };
    const notifier = new TaskLifecycleNotifierAdapter(logger, createNotification as any, taskRepository as any);

    await notifier.notifyCompleted('task-2', 'agency-1');

    expect(createNotification.execute).toHaveBeenCalledWith({
      type: NotificationType.AGENCY_COMPLETED,
      title: 'Research Agency concluída',
      description: 'Summary of findings from the research agency run.',
      metadata: {
        taskId: 'task-2',
        agencyId: 'agency-1',
        agencyName: 'Research Agency',
      },
    });
  });

  it('uses the normal deterministic completion notification for legacy worktree tasks', async () => {
    const logger = createLogger();
    const createNotification = { execute: mock(async () => ({ id: 'n-3' })) };
    const taskRepository = {
      findById: mock(async () => ({
        id: 'task-3',
        agencyId: 'agency-1',
        useWorktree: true,
        worktreeBranch: 'lilka/task-task-3',
        worktreeHeadSha: 'abc123def456',
        worktreePersistedAt: new Date('2026-07-27T12:00:00.000Z'),
        agentFinalReport: '## Resumo\n\nImplementação concluída com testes.',
        agency: { name: 'Dev Agency' },
      })),
      findBySpawnedByTaskId: mock(async () => [{ id: 'child-task-1' }]),
    };
    const notifier = new TaskLifecycleNotifierAdapter(logger, createNotification as any, taskRepository as any);

    await notifier.notifyCompleted('task-3', 'agency-1');

    expect(createNotification.execute).toHaveBeenCalledWith({
      type: NotificationType.AGENCY_COMPLETED,
      title: 'Dev Agency concluída',
      description: null,
      metadata: {
        taskId: 'task-3',
        agencyId: 'agency-1',
        agencyName: 'Dev Agency',
      },
    });
    expect(createNotification.execute).not.toHaveBeenCalledWith(expect.objectContaining({ type: NotificationType.TASK_REPORT_READY }));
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
