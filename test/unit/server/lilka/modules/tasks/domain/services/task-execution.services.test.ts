import { describe, expect, it } from 'bun:test';
import { TaskExecutionEventSchema } from '@/server/lilka/tasks/domain/dtos/task-execution.dto';
import { resolveExecutionCheckpoint } from '@/server/lilka/tasks/domain/services/task-execution-checkpoint.service';
import { TaskExecutionEventMapper } from '@/server/lilka/tasks/domain/services/task-execution-event-mapper.service';
import { TaskExecutionRecoveryService } from '@/server/lilka/tasks/domain/services/task-execution-recovery.service';
import { TaskExecutionSubscribeGuardService } from '@/server/lilka/tasks/domain/services/task-execution-subscribe-guard.service';
import { TaskExecutionVenueService } from '@/server/lilka/tasks/domain/services/task-execution-venue.service';
import type { ExecutableAgencyStep } from '@/server/lilka/tasks/domain/use-cases/types';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('resolveExecutionCheckpoint', () => {
  const steps: ExecutableAgencyStep[] = [
    { id: 'plan', name: 'Plan', order: 0, stepKind: 'normal', agent: { id: 'a1' }, allowedNextStepIds: ['exec'] } as ExecutableAgencyStep,
    { id: 'exec', name: 'Execute', order: 1, stepKind: 'normal', agent: { id: 'a2' }, allowedNextStepIds: ['review'] } as ExecutableAgencyStep,
    { id: 'review', name: 'Review', order: 2, stepKind: 'normal', agent: { id: 'a3' }, allowedNextStepIds: [] } as ExecutableAgencyStep,
    { id: 'final', name: 'Finalizado', order: 99, stepKind: 'final', allowedNextStepIds: [] } as ExecutableAgencyStep,
  ];

  it('starts from the first executable step on a fresh task', () => {
    const checkpoint = resolveExecutionCheckpoint(steps, [], 'initial mission', { entryStepId: 'plan' });
    expect(checkpoint).toEqual({ stepIndex: 0, input: 'initial mission' });
  });

  it('starts from the graph entry even when display order puts a downstream step first', () => {
    const evaluator = { id: 'evaluator', name: 'Evaluator', order: 0, agent: { id: 'a1' }, allowedNextStepIds: [] } as ExecutableAgencyStep;
    const executor = { id: 'executor', name: 'Executor', order: 1, agent: { id: 'a2' }, allowedNextStepIds: ['evaluator'] } as ExecutableAgencyStep;

    const checkpoint = resolveExecutionCheckpoint([evaluator, executor], [], 'mission', { entryStepId: 'executor' });

    expect(checkpoint).toEqual({ stepIndex: 1, input: 'mission' });
  });

  it('continues from the next step after the last completed execution', () => {
    const checkpoint = resolveExecutionCheckpoint(
      steps,
      [
        {
          stepId: 'plan',
          stepName: 'Plan',
          input: 'initial mission',
          output: 'plan output',
          status: 'completed',
          startedAt: '2026-01-01T00:00:00.000Z',
          completedAt: '2026-01-01T00:01:00.000Z',
        },
      ],
      'initial mission',
      { entryStepId: 'plan', resumeStepId: 'exec' },
    );

    expect(checkpoint).toEqual({ stepIndex: 1, input: 'plan output' });
  });

  it('resumes the sub-agency wrapper when an inner step visit is still running', () => {
    const wrapper = {
      id: 'wrapper',
      name: 'Wrapper',
      order: 1,
      subAgency: { id: 'nested-agency' },
      allowedNextStepIds: ['final'],
    } as ExecutableAgencyStep;
    const roots: ExecutableAgencyStep[] = [
      { id: 'author', name: 'Author', order: 0, stepKind: 'normal', agent: { id: 'a1' }, allowedNextStepIds: ['wrapper'] } as ExecutableAgencyStep,
      wrapper,
      { id: 'final', name: 'Finalizado', order: 99, stepKind: 'final', allowedNextStepIds: [] } as ExecutableAgencyStep,
    ];

    const checkpoint = resolveExecutionCheckpoint(
      roots,
      [
        {
          stepId: 'author',
          stepName: 'Author',
          input: 'mission',
          output: 'handoff',
          status: 'completed',
          startedAt: '2026-01-01T00:00:00.000Z',
          completedAt: '2026-01-01T00:01:00.000Z',
        },
        {
          stepId: 'wrapper',
          stepName: 'Wrapper',
          input: 'handoff',
          status: 'running',
          startedAt: '2026-01-01T00:02:00.000Z',
        },
        {
          stepId: 'inner-review',
          stepName: 'Inner review',
          input: 'nested handoff',
          status: 'running',
          startedAt: '2026-01-01T00:03:00.000Z',
        },
      ],
      'mission',
      { entryStepId: 'author' },
    );

    expect(checkpoint).toEqual({ stepIndex: 1, input: 'nested handoff' });
  });

  it('retries a stale running step in place', () => {
    const checkpoint = resolveExecutionCheckpoint(
      steps,
      [
        {
          stepId: 'exec',
          stepName: 'Execute',
          input: 'plan output',
          status: 'running',
          startedAt: '2026-01-01T00:02:00.000Z',
        },
      ],
      'initial mission',
      { entryStepId: 'plan' },
    );

    expect(checkpoint).toEqual({ stepIndex: 1, input: 'plan output' });
  });
});

describe('TaskExecutionEventMapper', () => {
  const mapper = new TaskExecutionEventMapper();

  it('maps only structural step lifecycle events', () => {
    expect(mapper.stepStarted('task-1', { id: 'step-1', name: 'Draft' } as any, 1)).toMatchObject({
      source: 'step',
      kind: 'step.started',
      type: 'step-start',
      taskId: 'task-1',
      stepId: 'step-1',
      stepName: 'Draft',
      attempt: 1,
    });
    expect(mapper.stepCompleted('task-1', { id: 'step-1', name: 'Draft' } as any, 1)).toMatchObject({
      source: 'step',
      kind: 'step.completed',
      type: 'step-done',
      taskId: 'task-1',
      stepId: 'step-1',
    });
  });

  it('keeps subscription event schema compatible with message stream chunks', () => {
    expect(
      TaskExecutionEventSchema.safeParse({
        id: 'event-1',
        sequence: 1,
        taskId: 'task-1',
        stepId: 'step-1',
        source: 'message',
        kind: 'message.chunk',
        type: 'text-delta',
        createdAt: new Date().toISOString(),
      }).success,
    ).toBe(true);
  });
});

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

describe('TaskExecutionSubscribeGuardService', () => {
  const runningTask = (heartbeatAt: Date | null) => ({
    id: 'task-1',
    status: TaskStatus.RUNNING,
    output: null,
    stepExecutions: [],
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:05.000Z'),
    executionHeartbeatAt: heartbeatAt,
  });

  it('keeps a task live while its persisted lease is fresh even without a local executor', async () => {
    const service = new TaskExecutionSubscribeGuardService(
      createPinoLoggerMock() as any,
      { findById: async () => runningTask(new Date()) } as any,
      { isActive: () => false } as any,
      { isLeaseStale: () => false, recoverTask: async () => false } as any,
    );

    const prepared = await service.prepare('task-1');

    expect(prepared.continueLive).toBe(true);
    expect(prepared.replay).toHaveLength(0);
  });

  it('asks the recovery service to atomically reclaim an expired lease', async () => {
    let recovered = false;
    const service = new TaskExecutionSubscribeGuardService(
      createPinoLoggerMock() as any,
      { findById: async () => runningTask(new Date('2026-01-01T00:00:00.000Z')) } as any,
      { isActive: () => false } as any,
      {
        isLeaseStale: () => true,
        recoverTask: async () => {
          recovered = true;
          return true;
        },
      } as any,
    );

    const prepared = await service.prepare('task-1');

    expect(recovered).toBe(true);
    expect(prepared.continueLive).toBe(true);
  });

  it('replays a terminal event without opening a live subscription', async () => {
    const task = { ...runningTask(null), status: TaskStatus.COMPLETED };
    const service = new TaskExecutionSubscribeGuardService(
      createPinoLoggerMock() as any,
      { findById: async () => task } as any,
      { isActive: () => false } as any,
      { isLeaseStale: () => false, recoverTask: async () => false } as any,
    );

    const prepared = await service.prepare('task-1');

    expect(prepared.continueLive).toBe(false);
    expect(prepared.replay[0].status).toBe(TaskStatus.COMPLETED);
  });
});

describe('TaskExecutionVenueService', () => {
  const service = new TaskExecutionVenueService();

  it('defaults to cloud when agency is cloud-enabled and platform auth is present', () => {
    expect(
      service.resolve(
        {
          type: TaskType.AGENCY,
          agencyId: 'agency-1',
          platformAuth: { accessToken: 'token', tenantId: '00000000-0000-4000-8000-000000000001' },
        },
        { cloudEnabled: true },
      ),
    ).toBe('cloud');
  });

  it('forces local execution when requested', () => {
    expect(
      service.resolve(
        {
          type: TaskType.AGENCY,
          agencyId: 'agency-1',
          executionVenue: 'local',
          platformAuth: { accessToken: 'token', tenantId: '00000000-0000-4000-8000-000000000001' },
        },
        { cloudEnabled: true },
      ),
    ).toBe('local');
  });

  it('rejects explicit cloud execution when agency is not cloud-enabled', () => {
    expect(() =>
      service.resolve(
        {
          type: TaskType.AGENCY,
          agencyId: 'agency-1',
          executionVenue: 'cloud',
          platformAuth: { accessToken: 'token', tenantId: '00000000-0000-4000-8000-000000000001' },
        },
        { cloudEnabled: false },
      ),
    ).toThrow('Agency is not configured for cloud execution');
  });
});
