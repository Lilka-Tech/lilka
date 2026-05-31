import { describe, expect, it, mock } from 'bun:test';
import { TaskLifecycleNotifierAdapter } from '@/server/lilka/tasks/outbound/adapters/task-lifecycle-notifier.adapter';

const createLogger = () =>
  ({
    debug: mock(() => {}),
    info: mock(() => {}),
    warn: mock(() => {}),
  }) as any;

describe('TaskLifecycleNotifierAdapter', () => {
  it('awaits task completion evaluation', async () => {
    const calls: string[] = [];
    const logger = createLogger();
    const notifier = new TaskLifecycleNotifierAdapter(logger, {
      evaluateCompletedTask: mock(async () => {
        calls.push('evaluation');
      }),
    } as any);

    await notifier.notifyCompleted('task-1', null);

    expect(calls).toEqual(['evaluation']);
  });

  it('logs evaluation failures without failing task lifecycle notification', async () => {
    const logger = createLogger();
    const notifier = new TaskLifecycleNotifierAdapter(logger, {
      evaluateCompletedTask: mock(async () => {
        throw new Error('evaluator unavailable');
      }),
    } as any);

    await expect(notifier.notifyCompleted('task-1', null)).resolves.toBeUndefined();
    expect((logger.warn.mock.calls as unknown[][]).map(([message]) => String(message)).join('\n')).toContain('evaluator unavailable');
  });

  it('allows deployments without a completion evaluation handler', async () => {
    const logger = createLogger();
    const notifier = new TaskLifecycleNotifierAdapter(logger);

    await expect(notifier.notifyCompleted('task-1', null)).resolves.toBeUndefined();
    expect(logger.debug).toHaveBeenCalled();
  });

  it('does not evaluate improvements on ordinary task updates', async () => {
    const evaluation = { evaluateCompletedTask: mock(async () => {}) };
    const notifier = new TaskLifecycleNotifierAdapter({ info: mock(() => {}) } as any, evaluation as any);

    await notifier.notifyUpdated({ id: 'task-1' } as any);

    expect(evaluation.evaluateCompletedTask).not.toHaveBeenCalled();
  });
});
