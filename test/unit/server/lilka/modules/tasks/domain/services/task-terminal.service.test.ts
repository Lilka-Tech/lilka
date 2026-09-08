import { describe, expect, it } from 'bun:test';
import { TaskTerminalService } from '@/server/lilka/tasks/domain/services/task-terminal.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskTerminalService', () => {
  it('applies the first terminal outcome and makes retries idempotent', async () => {
    const task: any = { id: 'task-1', status: 'running', output: null };
    const events: any[] = [];
    const repository = {
      update: async (_where: any, patch: any) => {
        if (task.status !== 'running' && task.status !== 'pending') return { affected: 0 };
        Object.assign(task, patch);
        return { affected: 1 };
      },
      findOne: async () => ({ ...task }),
    };
    const service = new TaskTerminalService(
      repository as any,
      {
        publishTask: (value: any) => events.push({ kind: 'snapshot', value }),
        publish: (_taskId: string, event: any) => events.push(event),
      } as any,
      createPinoLoggerMock() as any,
      { appendTaskEvent: async () => {}, finishTask: async () => {} } as any,
    );

    const first = await service.finalize({ taskId: task.id, status: 'completed' as any, summary: 'done', actorType: 'agent' });
    const retry = await service.finalize({ taskId: task.id, status: 'failed' as any, summary: 'late failure', actorType: 'system' });

    expect(first.applied).toBe(true);
    expect(retry.applied).toBe(false);
    expect(task.status).toBe('completed');
    expect(task.output).toBe('done');
    expect(events.filter((event) => event.kind === 'task.completed')).toHaveLength(1);
  });

  it('rejects a late callback after recovery assigned a new execution lease', async () => {
    const task: any = { id: 'task-1', status: 'running', output: null, executionRunnerId: 'attempt-new' };
    const repository = {
      update: async (where: any, patch: any) => {
        if (where.executionRunnerId && where.executionRunnerId !== task.executionRunnerId) return { affected: 0 };
        if (where.status && where.status !== task.status) return { affected: 0 };
        Object.assign(task, patch);
        return { affected: 1 };
      },
      findOne: async () => ({ ...task }),
    };
    const service = new TaskTerminalService(repository as any, { publishTask: () => {}, publish: () => {} } as any, createPinoLoggerMock() as any);

    const stale = await service.finalize({
      taskId: task.id,
      status: 'failed' as any,
      summary: 'late failure',
      executionAttemptId: 'attempt-old',
    });
    const current = await service.finalize({
      taskId: task.id,
      status: 'completed' as any,
      summary: 'current success',
      executionAttemptId: 'attempt-new',
    });

    expect(stale.applied).toBe(false);
    expect(current.applied).toBe(true);
    expect(task.status).toBe('completed');
    expect(task.terminalOutcome.executionAttemptId).toBe('attempt-new');
  });
  for (const failure of ['lookup', 'checkpoint']) {
    it(`preserves completion when optional Harness ${failure} fails`, async () => {
      const task: any = { id: 'task-1', status: 'running' };
      const logger = createPinoLoggerMock();
      const service = new TaskTerminalService(
        {
          update: async (_where: unknown, patch: object) => {
            Object.assign(task, patch);
            return { affected: 1 };
          },
          findOne: async () => task,
        } as any,
        { publishTask() {}, publish() {} } as any,
        logger as any,
        undefined,
        {
          get() {
            if (failure === 'lookup') throw new Error('missing provider');
            return {
              taskCompleted: async () => {
                throw new Error('checkpoint unavailable');
              },
            };
          },
        } as any,
      );
      const result = await service.finalize({ taskId: task.id, status: 'completed' as any });
      expect(result.applied).toBe(true);
      expect(result.task?.status).toBe('completed');
      expect(logger.warn).toHaveBeenCalled();
    });
  }
});
