import { describe, expect, it } from 'bun:test';
import { executeHarnessAgencySequence } from '@/server/apps/coding-agents/runner/harness/kernel/engine/harness-traversal.engine';
import { buildLineContextBlock } from '@/server/lilka/messages/domain/services/agency-orchestration-operational';
import { AgencyGraphTopologyService } from '@/server/lilka/steps/domain/services/agency-graph-topology.service';
import { StepReferenceValidator } from '@/server/lilka/steps/domain/validators/step-reference.validator';
import { QualityGateEvaluator } from '@/server/lilka/tasks/domain/services/quality-gate-evaluator.service';
import { StepPreparationService } from '@/server/lilka/tasks/domain/services/step-preparation.service';
import { StepStateManager } from '@/server/lilka/tasks/domain/services/step-state-manager.service';
import { TaskCancellationHandler } from '@/server/lilka/tasks/domain/services/task-cancellation-handler.service';
import { TaskExecutionEventMapper } from '@/server/lilka/tasks/domain/services/task-execution-event-mapper.service';
import { TaskLiveEventService } from '@/server/lilka/tasks/domain/services/task-live-event.service';
import { TaskProgressPublisher } from '@/server/lilka/tasks/domain/services/task-progress-publisher.service';
import { TaskStepTraversalService } from '@/server/lilka/tasks/domain/services/task-step-traversal.service';
import { CancelTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/cancel-task.use-case';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { ResolveHumanGateUseCase } from '@/server/lilka/tasks/domain/use-cases/resolve-human-gate.use-case';
import { DotAgentsTaskCapabilityService } from '@/server/lilka/tools/application/services/dotagents-task-capability.service';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { PortableAgencyCodec } from '@/server/shared/portable/portable-resource.codecs';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const logger = createPinoLoggerMock() as any;

function createInMemoryTaskRepo(initialTask: Record<string, any>) {
  const store = new Map<string, any>([[initialTask.id, structuredClone(initialTask)]]);
  let leaseReleased = false;
  const metricsCalls: any[] = [];

  const repo: any = {
    store,
    get leaseReleased() {
      return leaseReleased;
    },
    get metricsCalls() {
      return metricsCalls;
    },
    findById: async (id: string) => {
      const found = store.get(id);
      return found ? structuredClone(found) : null;
    },
    update: async (patch: Record<string, any>) => {
      const existing = store.get(patch.id);
      if (!existing) return null;
      const next = { ...existing };
      for (const [key, value] of Object.entries(patch)) {
        if (key !== 'id' && value !== undefined) next[key] = structuredClone(value);
      }
      next.updatedAt = new Date();
      store.set(patch.id, next);
      return structuredClone(next);
    },
    updateExecutionState: async (id: string, status: TaskStatus, output?: string | null) => {
      const existing = store.get(id);
      if (!existing) return;
      existing.status = status;
      if (output !== undefined) existing.output = output;
      if (status === TaskStatus.COMPLETED || status === TaskStatus.FAILED || status === TaskStatus.CANCELLED) {
        existing.pendingHumanGate = null;
        existing.pendingResumeRoute = null;
        existing.executionRunnerId = null;
        existing.executionHeartbeatAt = null;
      }
      store.set(id, existing);
    },
    updateExecutionMetrics: async (id: string, metrics: any) => {
      metricsCalls.push(metrics);
      const existing = store.get(id);
      if (!existing) return;
      Object.assign(existing, metrics);
      store.set(id, existing);
    },
    claimPendingExecutionLease: async (id: string, runnerId: string, now: Date) => {
      const existing = store.get(id);
      if (!existing || existing.status !== TaskStatus.PENDING) return false;
      existing.status = TaskStatus.RUNNING;
      existing.executionRunnerId = runnerId;
      existing.executionHeartbeatAt = now;
      leaseReleased = false;
      return true;
    },
    heartbeatExecutionLease: async (id: string, runnerId: string) => {
      const existing = store.get(id);
      return Boolean(existing && existing.status === TaskStatus.RUNNING && existing.executionRunnerId === runnerId);
    },
    releaseExecutionLease: async (id: string, runnerId: string) => {
      const existing = store.get(id);
      if (existing && existing.executionRunnerId === runnerId) {
        existing.executionRunnerId = null;
        existing.executionHeartbeatAt = null;
        leaseReleased = true;
      }
    },
    claimHumanGateResolution: async (id: string, patch: any) => {
      const existing = store.get(id);
      if (!existing || existing.status !== TaskStatus.WAITING_HUMAN) return false;
      existing.status = TaskStatus.PENDING;
      existing.stepId = patch.stepId ?? null;
      existing.completedStepIds = structuredClone(patch.completedStepIds ?? []);
      existing.stepExecutions = structuredClone(patch.stepExecutions ?? []);
      existing.pendingHumanGate = null;
      existing.pendingResumeRoute = structuredClone(patch.pendingResumeRoute ?? null);
      existing.executionRunnerId = null;
      existing.executionHeartbeatAt = null;
      store.set(id, existing);
      return true;
    },
    findByDependsOnTaskId: async () => [],
    findBySpawnedByTaskId: async () => [],
  };

  return repo;
}

function createHarness(agencies: Record<string, any>, onAgentCall: (input: any) => Promise<any>, initialTask: Record<string, any>) {
  const repo = createInMemoryTaskRepo(initialTask);
  const liveEvents = new TaskLiveEventService(logger);
  const eventMapper = new TaskExecutionEventMapper();
  const progressPublisher = new TaskProgressPublisher(liveEvents, eventMapper);
  const abortRegistry: any = {
    register: () => new AbortController(),
    abort: () => undefined,
    unregister: () => undefined,
    isTimedOut: () => false,
    getFailureReason: () => undefined,
    refreshTimeout: () => undefined,
  };
  const stepPrep = new StepPreparationService();
  const stateManager = new StepStateManager(progressPublisher, abortRegistry);
  const cancellationHandler = new TaskCancellationHandler(logger, abortRegistry);
  const qualityGateEvaluator = new QualityGateEvaluator();
  const agencyFinalStepService: any = {
    ensureTerminalSteps: async () => undefined,
    resolveFinalStepId: (steps: any[]) => steps.find((s) => s.stepKind === 'final')?.id ?? null,
    resolveFailStepId: (steps: any[]) => steps.find((s) => s.stepKind === 'fail')?.id ?? null,
  };
  const agencyService: any = {
    queryAgencyById: async (id: string) => structuredClone(agencies[id] ?? null),
  };
  const recordedHumanHandoffs: any[] = [];
  const messageService: any = {
    generateStepMessage: onAgentCall,
    recordHumanGateHandoff: async (handoff: any) => {
      recordedHumanHandoffs.push(handoff);
    },
  };
  const notifications: any[] = [];
  const notifier: any = {
    notifyCompleted: async (taskId: string) => notifications.push({ kind: 'completed', taskId }),
    notifyFailed: async (taskId: string) => notifications.push({ kind: 'failed', taskId }),
    notifyUpdated: async () => undefined,
    notifyAwaitingHuman: async (taskId: string, agencyId: string | null, gate: any) => notifications.push({ kind: 'waiting_human', taskId, agencyId, gate }),
  };

  const traversal = new TaskStepTraversalService(
    messageService,
    agencyService,
    cancellationHandler,
    progressPublisher,
    stepPrep,
    stateManager,
    qualityGateEvaluator,
    agencyFinalStepService,
    logger,
  );
  const worktrees: any = {
    resolveProjectExecutionPath: async () => '',
    resolveExecutionPath: async () => '',
  };
  const executeTask = new ExecuteTaskUseCase(
    logger,
    repo,
    messageService,
    agencyService,
    notifier,
    abortRegistry,
    liveEvents,
    qualityGateEvaluator,
    stepPrep,
    traversal,
    agencyFinalStepService,
    worktrees,
    undefined,
    undefined,
    undefined,
    undefined,
    new AgencyGraphTopologyService(),
  );
  const resolveHumanGate = new ResolveHumanGateUseCase(logger, repo, liveEvents, executeTask, notifier, messageService);
  const cancelTask = new CancelTaskUseCase(repo, liveEvents, abortRegistry, notifier, logger);

  return { repo, liveEvents, executeTask, resolveHumanGate, cancelTask, recordedHumanHandoffs, notifications };
}

async function waitForStatus(repo: any, taskId: string, target: TaskStatus, timeoutMs = 2000): Promise<any> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const task = await repo.findById(taskId);
    if (task?.status === target) return task;
    await new Promise((r) => setTimeout(r, 10));
  }
  return repo.findById(taskId);
}

describe('Human Gate Station — validation, pause, resume, sub-lines, tools & portability', () => {
  it('validates human_gate topology constraints and executability without agentId', async () => {
    const validator = new StepReferenceValidator(
      logger,
      {
        findById: async (id: string) => ({ id, agencyId: 'line-1', name: 'Parent', stepKind: 'normal', allowedNextStepIds: [] }),
        findByAgency: async () => [],
      } as any,
      { findById: async (id: string) => ({ id, projectId: 'proj-1' }) } as any,
      { findAgentById: async (id: string) => ({ id, scopeProjectId: 'proj-1' }) } as any,
    );

    const created = await validator.validateCreate({
      agencyId: 'line-1',
      name: 'Human Review',
      stepKind: 'human_gate',
      allowedNextStepIds: [],
    });
    expect(created.agentId).toBeUndefined();

    await expect(
      validator.validateCreate({
        agencyId: 'line-1',
        name: 'Bad Nested Gate',
        stepKind: 'human_gate',
        parentId: 'parent-1',
      }),
    ).rejects.toThrow(/cannot be nested inside a parallel branch/i);

    await expect(
      validator.validateCreate({
        agencyId: 'line-1',
        name: 'Bad SubLine Gate',
        stepKind: 'human_gate',
        subAgencyId: 'sub-1',
      }),
    ).rejects.toThrow(/cannot be combined with a sub-line/i);

    const topology = new AgencyGraphTopologyService();
    const validation = topology.validate({
      id: 'line-1',
      name: 'Review Line',
      entryStepId: 's-gate',
      steps: [
        { id: 's-gate', name: 'Human Review', stepKind: 'human_gate', agentId: null, allowedNextStepIds: ['s-final'] },
        { id: 's-final', name: 'Completed', stepKind: 'final', allowedNextStepIds: [] },
      ],
    });
    expect(validation.entryStep?.id).toBe('s-gate');
    expect(validation.unreachableSteps).toHaveLength(0);
  });

  it('pauses at human_gate, notifies inbox, supports rework loop and direct terminal completion with send_task', async () => {
    const agentCalls: Array<{ stepId: string; input: string }> = [];
    const agency = {
      id: 'line-1',
      name: 'Delivery With Review',
      entryStepId: 's-exec',
      steps: [
        { id: 's-exec', agencyId: 'line-1', name: 'Executor', stepKind: 'normal', agent: { id: 'a-exec', name: 'Engineer' }, allowedNextStepIds: ['s-gate'] },
        {
          id: 's-gate',
          agencyId: 'line-1',
          name: 'Human Review',
          description: 'Approve diff or send back to Executor',
          stepKind: 'human_gate',
          agent: null,
          allowedNextStepIds: ['s-exec', 's-final', 's-fail'],
        },
        { id: 's-final', agencyId: 'line-1', name: 'Completed', stepKind: 'final', allowedNextStepIds: [] },
        { id: 's-fail', agencyId: 'line-1', name: 'Failed', stepKind: 'fail', allowedNextStepIds: [] },
      ],
    };

    const { repo, executeTask, resolveHumanGate, recordedHumanHandoffs, notifications } = createHarness(
      { 'line-1': agency },
      async (input) => {
        agentCalls.push({ stepId: input.stepId, input: input.input });
        const pass = agentCalls.length;
        return {
          messageId: `m-${pass}`,
          output: `Implemented pass ${pass}`,
          usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
          sendTasks: [
            {
              targetStepId: 's-gate',
              instruction: `Please review pass ${pass}`,
              observations: `Pass ${pass} summary`,
              artifacts: [`src/feature-v${pass}.ts`],
              verification: `Tests green on pass ${pass}`,
            },
          ],
        };
      },
      {
        id: 'task-1',
        type: TaskType.AGENCY,
        status: TaskStatus.PENDING,
        agencyId: 'line-1',
        input: 'Build feature X',
        collaborationProtocolVersion: 3,
        completedStepIds: [],
        stepExecutions: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    );

    await executeTask.execute('task-1');

    const paused1 = await repo.findById('task-1');
    expect(paused1.status).toBe(TaskStatus.WAITING_HUMAN);
    expect(repo.leaseReleased).toBe(true);
    expect(paused1.pendingHumanGate?.stepId).toBe('s-gate');
    expect(paused1.pendingHumanGate?.receivedHandoff.fromStationName).toBe('Executor');
    expect(paused1.pendingHumanGate?.receivedHandoff.instruction).toBe('Please review pass 1');
    expect(paused1.pendingHumanGate?.receivedHandoff.artifacts).toEqual(['src/feature-v1.ts']);
    expect(paused1.pendingHumanGate?.destinations.map((d: any) => `${d.id}:${d.isReturn ? 'ret' : d.isTerminal ? 'term' : 'fwd'}`)).toEqual([
      's-exec:ret',
      's-final:term',
      's-fail:term',
    ]);
    expect(paused1.pendingHumanGate?.suggestedWalkthrough).toContain('src/feature-v1.ts');
    expect(notifications.some((n) => n.kind === 'waiting_human' && n.gate.stepId === 's-gate')).toBe(true);

    // Reject unauthorized target
    await expect(resolveHumanGate.execute({ taskId: 'task-1', targetStepId: 'unknown-step', instruction: 'Nope' })).rejects.toThrow(
      /Unknown send_task destination/i,
    );

    // Human routes BACK to Executor with rework instructions
    await resolveHumanGate.execute({
      taskId: 'task-1',
      targetStepId: 's-exec',
      instruction: 'Add rate limiting before approval',
      observations: 'Missing 429 guard on /api/login',
      artifacts: ['src/middleware/rate-limit.ts'],
      verification: 'Checked diff manually',
    });

    // Wait for Executor pass 2 to hit Human Review again
    const paused2 = await waitForStatus(repo, 'task-1', TaskStatus.WAITING_HUMAN);
    expect(paused2.status).toBe(TaskStatus.WAITING_HUMAN);
    expect(agentCalls).toHaveLength(2);
    expect(agentCalls[1].input).toContain('Add rate limiting before approval');
    expect(agentCalls[1].input).toContain('Missing 429 guard on /api/login');
    expect(recordedHumanHandoffs).toHaveLength(1);
    expect(recordedHumanHandoffs[0].targetStepId).toBe('s-exec');

    // Concurrent double-resolve guard: resolve once to Completed, second must fail with Conflict
    const [first, second] = await Promise.allSettled([
      resolveHumanGate.execute({
        taskId: 'task-1',
        targetStepId: 'Completed',
        instruction: 'Looks great, ready to ship!',
      }),
      resolveHumanGate.execute({
        taskId: 'task-1',
        targetStepId: 'Completed',
        instruction: 'Duplicate click',
      }),
    ]);
    expect(first.status).toBe('fulfilled');
    expect(second.status).toBe('rejected');

    const completed = await waitForStatus(repo, 'task-1', TaskStatus.COMPLETED);
    expect(completed.status).toBe(TaskStatus.COMPLETED);
    expect(completed.pendingHumanGate).toBeNull();
    expect(completed.pendingResumeRoute).toBeNull();
    expect(completed.tokensIn).toBe(200);
    expect(completed.tokensOut).toBe(100);
    expect(recordedHumanHandoffs).toHaveLength(2);
    expect(recordedHumanHandoffs[1].targetStepId).toBe('s-final');
  });

  it('pauses and resumes cleanly when human_gate is inside a Sub-line', async () => {
    const calls: string[] = [];
    const subLine = {
      id: 'sub-1',
      name: 'Sub Review Flow',
      entryStepId: 'sub-a',
      steps: [
        { id: 'sub-a', agencyId: 'sub-1', name: 'Inner Draft', stepKind: 'normal', agent: { id: 'a-1', name: 'Drafter' }, allowedNextStepIds: ['sub-gate'] },
        { id: 'sub-gate', agencyId: 'sub-1', name: 'Inner Human Gate', stepKind: 'human_gate', agent: null, allowedNextStepIds: ['sub-b', 'sub-final'] },
        { id: 'sub-b', agencyId: 'sub-1', name: 'Inner Polish', stepKind: 'normal', agent: { id: 'a-2', name: 'Polisher' }, allowedNextStepIds: ['sub-final'] },
        { id: 'sub-final', agencyId: 'sub-1', name: 'Completed', stepKind: 'final', allowedNextStepIds: [] },
        { id: 'sub-fail', agencyId: 'sub-1', name: 'Failed', stepKind: 'fail', allowedNextStepIds: [] },
      ],
    };
    const rootLine = {
      id: 'root-1',
      name: 'Root Line',
      entryStepId: 'r-wrap',
      steps: [
        {
          id: 'r-wrap',
          agencyId: 'root-1',
          name: 'Run Sub',
          stepKind: 'normal',
          subAgency: { id: 'sub-1', name: 'Sub Review Flow' },
          allowedNextStepIds: ['r-end'],
        },
        { id: 'r-end', agencyId: 'root-1', name: 'Root Finish', stepKind: 'normal', agent: { id: 'a-3', name: 'Finisher' }, allowedNextStepIds: ['r-final'] },
        { id: 'r-final', agencyId: 'root-1', name: 'Completed', stepKind: 'final', allowedNextStepIds: [] },
        { id: 'r-fail', agencyId: 'root-1', name: 'Failed', stepKind: 'fail', allowedNextStepIds: [] },
      ],
    };

    const { repo, executeTask, resolveHumanGate } = createHarness(
      { 'root-1': rootLine, 'sub-1': subLine },
      async (input) => {
        calls.push(input.stepId);
        if (input.stepId === 'sub-a') {
          return { messageId: 'm1', output: 'Draft ready', sendTasks: [{ targetStepId: 'sub-gate', instruction: 'Review inner draft' }] };
        }
        if (input.stepId === 'sub-b') {
          return { messageId: 'm2', output: 'Polished', sendTasks: [{ targetStepId: 'sub-final', instruction: 'Inner done', label: 'concluído' }] };
        }
        return {
          messageId: 'm3',
          output: 'All done',
          sendTasks: [
            {
              targetStepId: 'r-final',
              instruction: 'Root finished',
              label: 'concluído',
              walkthrough: 'Completed root line after nested sub-line human review and polish.',
            },
          ],
        };
      },
      {
        id: 'task-sub',
        type: TaskType.AGENCY,
        status: TaskStatus.PENDING,
        agencyId: 'root-1',
        input: 'Start nested flow',
        collaborationProtocolVersion: 3,
        completedStepIds: [],
        stepExecutions: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    );

    await executeTask.execute('task-sub');

    const paused = await repo.findById('task-sub');
    expect(paused.status).toBe(TaskStatus.WAITING_HUMAN);
    expect(paused.pendingHumanGate?.agencyId).toBe('sub-1');
    expect(paused.pendingHumanGate?.stepId).toBe('sub-gate');
    expect(paused.pendingHumanGate?.invocationPath).toHaveLength(1);
    expect(paused.pendingHumanGate?.invocationPath[0].wrapperStepId).toBe('r-wrap');

    const wrapperBefore = paused.stepExecutions.filter((r: any) => r.stepId === 'r-wrap');
    expect(wrapperBefore).toHaveLength(1);
    expect(wrapperBefore[0].status).toBe('waiting_human');

    await resolveHumanGate.execute({
      taskId: 'task-sub',
      targetStepId: 'sub-b',
      instruction: 'Polish section 2 and finish sub-line',
    });

    const completed = await waitForStatus(repo, 'task-sub', TaskStatus.COMPLETED);
    expect(completed.status).toBe(TaskStatus.COMPLETED);
    expect(calls).toEqual(['sub-a', 'sub-b', 'r-end']);
    // Wrapper visit was reused, not duplicated!
    const wrapperAfter = completed.stepExecutions.filter((r: any) => r.stepId === 'r-wrap');
    expect(wrapperAfter).toHaveLength(1);
    expect(wrapperAfter[0].status).toBe('completed');
  });

  it('allows cancelling a task in waiting_human state', async () => {
    const agency = {
      id: 'line-cancel',
      name: 'Cancel Line',
      entryStepId: 's-gate',
      steps: [
        { id: 's-gate', agencyId: 'line-cancel', name: 'Human Gate', stepKind: 'human_gate', agent: null, allowedNextStepIds: ['s-final'] },
        { id: 's-final', agencyId: 'line-cancel', name: 'Completed', stepKind: 'final', allowedNextStepIds: [] },
      ],
    };
    const { repo, executeTask, cancelTask } = createHarness({ 'line-cancel': agency }, async () => ({ messageId: 'unused', output: '' }), {
      id: 'task-cancel',
      type: TaskType.AGENCY,
      status: TaskStatus.PENDING,
      agencyId: 'line-cancel',
      input: 'Await review',
      collaborationProtocolVersion: 3,
      completedStepIds: [],
      stepExecutions: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await executeTask.execute('task-cancel');
    expect((await repo.findById('task-cancel')).status).toBe(TaskStatus.WAITING_HUMAN);

    const cancelled = await cancelTask.execute('task-cancel');
    expect(cancelled?.status).toBe(TaskStatus.CANCELLED);
    expect(cancelled?.pendingHumanGate).toBeNull();
  });

  it('returns immediately from create_task({ wait: true }) and wait_for_task when paused at human_gate', async () => {
    const agency = {
      id: 'line-wait',
      name: 'Wait Line',
      entryStepId: 's-gate',
      steps: [
        { id: 's-gate', agencyId: 'line-wait', name: 'Approval Gate', stepKind: 'human_gate', agent: null, allowedNextStepIds: ['s-final'] },
        { id: 's-final', agencyId: 'line-wait', name: 'Completed', stepKind: 'final', allowedNextStepIds: [] },
      ],
    };
    const initialTask = {
      id: 'task-wait',
      type: TaskType.AGENCY,
      status: TaskStatus.PENDING,
      agencyId: 'line-wait',
      projectId: 'proj-1',
      input: 'Check deployment',
      collaborationProtocolVersion: 3,
      completedStepIds: [],
      stepExecutions: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const { repo, liveEvents, executeTask } = createHarness({ 'line-wait': agency }, async () => ({ messageId: 'm', output: '' }), initialTask);
    const capability = new DotAgentsTaskCapabilityService(
      repo,
      { execute: async () => ({ task: await repo.findById('task-wait') }) } as any,
      { mapTaskSummary: (t: any) => t } as any,
      undefined,
      executeTask,
      { findByProjectId: async () => [agency], findAll: async () => [agency] } as any,
      liveEvents,
    );
    const tools = capability.build({ projectId: 'proj-1' }) as any;

    const results: any[] = [];
    for await (const chunk of tools.create({ lineId: 'line-wait', input: 'Check deployment', wait: true }, { projectId: 'proj-1' })) {
      results.push(chunk);
    }
    const finalChunk = results.at(-1);
    expect(finalChunk.success).toBe(true);
    expect(finalChunk.action).toBe('waiting_human');
    expect(finalChunk.status).toBe('waiting_human');
    expect(finalChunk.waitingForHuman).toBe(true);
    expect(finalChunk.humanGate.stepName).toBe('Approval Gate');

    const waitRes = await tools.waitForTask({ taskId: 'task-wait' });
    expect(waitRes.success).toBe(true);
    expect(waitRes.action).toBe('waiting_human');
    expect(waitRes.waitingForHuman).toBe(true);
  });

  it('fails closed in cloud harness traversal for human_gate stations', async () => {
    await expect(
      executeHarnessAgencySequence({
        runtime: {
          taskId: 't-cloud',
          agencyId: 'a-cloud',
          abortSignal: new AbortController().signal,
          collaborationProtocolVersion: 3,
          usage: { tokensIn: 0, tokensOut: 0, costUsd: null },
          attemptsByStep: new Map(),
          stepExecutions: [],
          completedStepIds: new Set(),
        } as any,
        steps: [
          { id: 's-gate', name: 'Human Review', stepKind: 'human_gate', allowedNextStepIds: ['s-final'] },
          { id: 's-final', name: 'Completed', stepKind: 'final', allowedNextStepIds: [] },
        ],
        initialInput: 'test',
        systemPrompt: '',
        entryStepId: 's-gate',
        executeAgentStep: async () => ({ output: '', usage: {} }),
      }),
    ).rejects.toThrow(/Human gate station "Human Review" is not supported in cloud harness traversal/i);
  });

  it('round-trips human_gate stations through PortableAgencyCodec and renders human_gate in line_context', () => {
    const markdown = PortableAgencyCodec.serialize({
      metadata: { id: 'line-portable', name: 'Portable Review', description: 'Line with human gate', version: 1 },
      config: {
        entryStepId: 'step:1',
        output: { path: null, format: 'md' },
        steps: [
          {
            id: 'step:1',
            name: 'Human Review',
            description: 'Review before shipping',
            kind: 'human_gate',
            agentRef: null,
            subAgencyRef: null,
            parentId: null,
            allowedNextStepIds: ['step:final'],
            maxRetries: 3,
          },
        ],
      },
    });
    const parsed = PortableAgencyCodec.parse(markdown);
    expect(parsed.config.steps[0].kind).toBe('human_gate');
    expect(parsed.config.steps[0].agentRef).toBeNull();

    const contextBlock = buildLineContextBlock({
      lineName: 'Delivery',
      lineGoal: 'Ship safely',
      currentStepId: 's-exec',
      currentStepName: 'Executor',
      completionMode: 'handoff',
      allowedNextStepIds: ['s-gate'],
      topologySteps: [
        { id: 's-exec', name: 'Executor', stepKind: 'normal', agentName: 'Engineer', allowedNextStepIds: ['s-gate'] },
        { id: 's-gate', name: 'Human Review', stepKind: 'human_gate', agentName: null, allowedNextStepIds: ['s-final'] },
        { id: 's-final', name: 'Completed', stepKind: 'final', allowedNextStepIds: [] },
      ],
    });
    expect(contextBlock).toContain('Human Review (human gate)');
    expect(contextBlock).toContain('(human reviewer)');
    expect(contextBlock).toContain('[owner: Human Reviewer — pauses Line for human review]');
  });
});
