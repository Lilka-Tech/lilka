import { describe, expect, it } from 'bun:test';
import { TaskExecutionRecoveryService } from '@/server/lilka/tasks/domain/services/task-execution-recovery.service';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskExecutionRecoveryService', () => {
  it('terminates interrupted curation without blindly resuming the model', async () => {
    const task = { id: 'curation-task', triggerExecution: { curation: { batchId: 'batch' } }, executionHeartbeatAt: new Date(0) };
    let executed = false;
    let updated: any;
    const service = new TaskExecutionRecoveryService(
      createPinoLoggerMock() as any,
      {
        requeueStaleExecution: async () => true,
        update: async (value: any) => {
          updated = value;
        },
        findById: async () => updated,
      } as any,
      { publishTask() {} } as any,
      {
        execute: async () => {
          executed = true;
        },
      } as any,
      { execute: async () => ({ resumeInterruptedTasks: true }) } as any,
    );
    expect(await service.recoverTask(task as any)).toBe(true);
    expect(executed).toBe(false);
    expect(updated.status).toBe(TaskStatus.FAILED);
    expect(updated.terminalOutcome.reason).toBe('interrupted');
  });
  it('atomically requeues an expired lease, preserves completed progress, then resumes it', async () => {
    const task = {
      id: 'task-stale',
      status: TaskStatus.RUNNING,
      executionHeartbeatAt: new Date('2026-01-01T00:00:00.000Z'),
      completedStepIds: ['step-1'],
      stepExecutions: [{ stepId: 'step-2', stepName: 'Review', status: 'running', input: 'review' }],
    };
    let requeued = false;
    let prepared = false;
    let executed = false;
    const service = new TaskExecutionRecoveryService(
      createPinoLoggerMock() as any,
      {
        requeueStaleExecution: async () => (requeued = true),
        prepareForResume: async () => (prepared = true),
        resetForRetry: async () => undefined,
        findById: async () => ({ ...task, status: TaskStatus.PENDING }),
      } as any,
      { publishTask: () => undefined } as any,
      { execute: async () => (executed = true) } as any,
    );

    const recovered = await service.recoverTask(task as any, new Date('2026-01-01T00:01:00.000Z'));

    expect(recovered).toBe(true);
    expect(requeued).toBe(true);
    expect(prepared).toBe(true);
    expect(executed).toBe(true);
  });

  it('does not take over a fresh heartbeat', async () => {
    const task = { id: 'task-fresh', executionHeartbeatAt: new Date('2026-01-01T00:01:01.000Z') };
    let requeued = false;
    const service = new TaskExecutionRecoveryService(
      createPinoLoggerMock() as any,
      { requeueStaleExecution: async () => (requeued = true) } as any,
      { publishTask: () => undefined } as any,
      { execute: async () => undefined } as any,
    );

    const recovered = await service.recoverTask(task as any, new Date('2026-01-01T00:01:00.000Z'));

    expect(recovered).toBe(false);
    expect(requeued).toBe(false);
  });

  it('atomically terminates a stale task without model execution when recovery is disabled', async () => {
    const task = { id: 'task-stale', output: 'partial output', executionHeartbeatAt: new Date('2026-01-01T00:00:00.000Z') };
    let executed = false;
    let update: Record<string, unknown> | undefined;
    const service = new TaskExecutionRecoveryService(
      createPinoLoggerMock() as any,
      {
        requeueStaleExecution: async () => true,
        update: async (value: Record<string, unknown>) => (update = value),
      } as any,
      { publishTask: () => undefined } as any,
      { execute: async () => (executed = true) } as any,
      { execute: async () => ({ resumeInterruptedTasks: false }) } as any,
    );

    expect(await service.recoverTask(task as any, new Date('2026-01-01T00:01:00.000Z'))).toBe(true);
    expect(executed).toBe(false);
    expect(update).toEqual(expect.objectContaining({ status: TaskStatus.FAILED, terminalOutcome: expect.objectContaining({ reason: 'interrupted' }) }));
  });
});
