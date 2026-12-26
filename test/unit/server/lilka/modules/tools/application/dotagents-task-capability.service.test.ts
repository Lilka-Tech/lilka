import { describe, expect, it, mock } from 'bun:test';
import { TaskLiveEventService } from '@/server/lilka/tasks/domain/services/task-live-event.service';
import { DotAgentsTaskCapabilityService } from '@/server/lilka/tools/application/services/dotagents-task-capability.service';
import { DOTAGENTS_SCRIPT_TOOLS } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { WorkspaceToolsMappers } from '@/server/lilka/tools/outbound/tools/workspace-mappers';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const mockLogger = createPinoLoggerMock() as any;

function makeTask(overrides: Record<string, unknown> = {}) {
  return {
    id: 'task-1',
    type: 'agency',
    status: 'running',
    agencyId: '11111111-1111-4111-8111-111111111111',
    projectId: 'proj-1',
    agentId: null,
    context: null,
    input: 'Build feature X',
    output: null,
    stepExecutions: [],
    terminalOutcome: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as any;
}

async function collectStream<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const items: T[] = [];
  for await (const item of iterable) {
    items.push(item);
  }
  return items;
}

describe('DotAgentsTaskCapabilityService', () => {
  it('accepts lineId as an alias for agencyId in create_task (wait: false), infers type="agency", normalizes title, and resolves Line names in active project', async () => {
    const lineUuid = '11111111-1111-4111-8111-111111111111';
    const createTask = {
      execute: mock(async (payload: any) => ({
        task: { id: 'task-1', title: payload.title ?? null, type: payload.type, status: 'pending', spawnedByTaskId: payload.spawnedByTaskId ?? null },
      })),
    };
    const agencyRepo = {
      findByProjectId: mock(async () => [{ id: lineUuid, name: 'Code Review Line' }]),
    };
    const capability = new DotAgentsTaskCapabilityService(
      {} as any,
      createTask as any,
      new WorkspaceToolsMappers(),
      undefined,
      undefined,
      agencyRepo as any,
    ).build({ projectId: 'proj-1' }) as any;

    const chunks = await collectStream(
      capability.create(
        { lineId: 'code-review-line', title: '  Review PR #42  ', input: 'Run the review line', wait: false },
        { projectId: 'proj-1', agentId: 'agent-1', conversationId: 'conv-1', taskId: null },
      ),
    );
    const created = chunks.at(-1) as any;

    expect(chunks).toHaveLength(1);
    expect(created.id).toBe('task-1');
    expect(created.title).toBe('Review PR #42');
    expect(created.type).toBe('agency');
    expect(created.lineId).toBe(lineUuid);
    expect(createTask.execute.mock.calls[0][0].agencyId).toBe(lineUuid);
    expect(createTask.execute.mock.calls[0][0].type).toBe('agency');
    expect(createTask.execute.mock.calls[0][0].title).toBe('Review PR #42');
    expect(createTask.execute.mock.calls[0][0].autoStart).toBe(true);
  });

  it('accepts both string IDs and { lineId } / { agencyId } objects in listByAgency and validates non-empty id', async () => {
    const findByAgencyId = mock(async (agencyId: string) => [
      { id: `task-for-${agencyId}`, type: 'agency', status: 'completed', projectId: 'proj-1', agencyId, createdAt: new Date(), updatedAt: new Date() },
    ]);
    const capability = new DotAgentsTaskCapabilityService({ findByAgencyId } as any, {} as any, new WorkspaceToolsMappers()).build({
      projectId: 'proj-1',
    }) as any;

    const fromString = await capability.listByAgency('line-1');
    const fromLineId = await capability.listByAgency({ lineId: 'line-2' });
    const fromAgencyId = await capability.listByAgency({ agencyId: 'line-3' });

    expect(fromString[0].id).toBe('task-for-line-1');
    expect(fromLineId[0].id).toBe('task-for-line-2');
    expect(fromAgencyId[0].id).toBe('task-for-line-3');
    await expect(capability.listByAgency('')).rejects.toThrow(/Either lineId or agencyId is required/);
  });

  it('get accepts string or { id } / { taskId } and returns rich details with steps, bypasses, terminalOutcome, error, and comments', async () => {
    const task = makeTask({
      id: 'task-rich',
      status: 'completed',
      output: 'All done',
      context: {
        qualityGateBypasses: [{ stepName: 'AdversarialReviewer', attempt: 2, maxRetries: 2, feedback: 'Minor lint note' }],
      },
      stepExecutions: [
        {
          stepId: 's-1',
          stepName: 'Implementer',
          agentId: 'a-1',
          agentName: 'Implementer',
          input: 'go',
          output: 'patched',
          status: 'completed',
          attempt: 1,
        },
        {
          stepId: 's-2',
          stepName: 'AdversarialReviewer',
          agentId: 'a-2',
          agentName: 'Reviewer',
          input: 'check',
          output: 'needs rework',
          status: 'completed',
          attempt: 1,
          validation: { status: 'changes_requested', feedback: 'Missing edge test' },
        },
      ],
      terminalOutcome: {
        status: 'completed',
        summary: 'All done',
        validation: 'quality_gate_bypassed',
        failureCode: 'QUALITY_GATE_BYPASSED',
        failureMessage: 'AdversarialReviewer (2/2): Minor lint note',
      },
    });
    const taskComments = {
      list: mock(async () => ({
        comments: [{ id: 'c-1', body: 'Reviewed edge cases', authorType: 'agent', authorId: 'a-2', authorName: 'Reviewer', createdAt: new Date() }],
        nextCursor: null,
      })),
    };
    const capability = new DotAgentsTaskCapabilityService(
      { findById: mock(async () => task) } as any,
      {} as any,
      new WorkspaceToolsMappers(),
      taskComments as any,
    ).build({
      projectId: 'proj-1',
    }) as any;

    const fromString = await capability.get('task-rich');
    const fromIdObj = await capability.get({ id: 'task-rich' });
    const fromTaskIdObj = await capability.get({ taskId: 'task-rich' });

    for (const detail of [fromString, fromIdObj, fromTaskIdObj]) {
      expect(detail.lineId).toBe('11111111-1111-4111-8111-111111111111');
      expect(detail.stepExecutions).toHaveLength(2);
      expect(detail.stepExecutions[1].validation).toMatchObject({ status: 'changes_requested', feedback: 'Missing edge test' });
      expect(detail.qualityGateBypasses).toHaveLength(1);
      expect(detail.terminalOutcome?.failureCode).toBe('QUALITY_GATE_BYPASSED');
      expect(detail.error).toContain('Minor lint note');
      expect(detail.comments).toHaveLength(1);
    }
  });

  it('create streams station progress by default (wait=true) for Implementer -> AdversarialReviewer rework flow and yields rich terminal summary with title', async () => {
    const liveEvents = new TaskLiveEventService(mockLogger);
    const lineId = '22222222-2222-4222-8222-222222222222';
    const taskState = makeTask({ id: 'task-line-1', title: 'Build DAG engine', agencyId: lineId, status: 'pending' });
    const createTask = {
      execute: mock(async (payload: any) => {
        expect(payload.autoStart).toBe(false);
        expect(payload.agencyId).toBe(lineId);
        expect(payload.title).toBe('Build DAG engine');
        return { task: taskState };
      }),
    };
    const executeTask = {
      execute: mock(async (taskId: string) => {
        taskState.status = 'running';
        liveEvents.publish(taskId, {
          source: 'step',
          kind: 'step.started',
          type: 'step-start',
          taskId,
          stepId: 's-impl',
          stepName: 'Implementer',
          agentName: 'Implementer',
          attempt: 1,
        });
        liveEvents.publish(taskId, {
          source: 'step',
          kind: 'step.quality_gate.result',
          type: 'quality-gate-result',
          taskId,
          stepId: 's-rev',
          stepName: 'AdversarialReviewer',
          attempt: 1,
          passed: false,
          feedback: 'Add negative test case',
        });
        liveEvents.publish(taskId, {
          source: 'step',
          kind: 'step.started',
          type: 'step-start',
          taskId,
          stepId: 's-impl',
          stepName: 'Implementer',
          agentName: 'Implementer',
          attempt: 2,
        });
        liveEvents.publish(taskId, {
          source: 'step',
          kind: 'step.quality_gate.result',
          type: 'quality-gate-result',
          taskId,
          stepId: 's-rev',
          stepName: 'AdversarialReviewer',
          attempt: 2,
          passed: true,
          feedback: 'Approved after rework',
        });
        taskState.status = 'completed';
        taskState.output = 'Feature implemented and verified after rework';
        taskState.stepExecutions = [
          { stepId: 's-impl', stepName: 'Implementer', agentName: 'Implementer', status: 'completed', attempt: 1, input: 'go', output: 'v1' },
          {
            stepId: 's-rev',
            stepName: 'AdversarialReviewer',
            agentName: 'Reviewer',
            status: 'completed',
            attempt: 1,
            input: 'v1',
            output: 'rework',
            validation: { status: 'changes_requested', feedback: 'Add negative test case' },
          },
          { stepId: 's-impl', stepName: 'Implementer', agentName: 'Implementer', status: 'completed', attempt: 2, input: 'fix', output: 'v2' },
          {
            stepId: 's-rev',
            stepName: 'AdversarialReviewer',
            agentName: 'Reviewer',
            status: 'completed',
            attempt: 2,
            input: 'v2',
            output: 'ok',
            validation: { status: 'approved', feedback: 'Approved after rework' },
          },
        ];
        taskState.terminalOutcome = { status: 'completed', summary: taskState.output };
        liveEvents.publish(taskId, {
          source: 'task',
          kind: 'task.completed',
          type: 'done',
          taskId,
          status: 'completed' as any,
        });
      }),
    };
    const agencyRepo = {
      findByProjectId: mock(async () => [{ id: lineId, name: 'Impl Review Line' }]),
    };
    const taskComments = {
      list: mock(async () => ({
        comments: [{ id: 'c-1', body: 'Rework fixed edge case', authorType: 'agent', authorId: 'a-rev', authorName: 'Reviewer', createdAt: new Date() }],
        nextCursor: null,
      })),
    };

    const capability = new DotAgentsTaskCapabilityService(
      { findById: mock(async () => taskState) } as any,
      createTask as any,
      new WorkspaceToolsMappers(),
      taskComments as any,
      executeTask as any,
      agencyRepo as any,
      liveEvents,
    ).build({ projectId: 'proj-1' }) as any;

    const yielded: any[] = [];
    for await (const chunk of capability.create(
      { lineId: 'Impl Review Line', title: 'Build DAG engine', input: 'Build DAG engine' },
      { projectId: 'proj-1', agentId: 'lilkagent', conversationId: 'conv-1', taskId: null },
    )) {
      yielded.push(chunk);
    }

    const progressChunks = yielded.slice(0, -1);
    const finalSummary = yielded.at(-1);

    expect(progressChunks.length).toBeGreaterThanOrEqual(4);
    expect(progressChunks.some((chunk) => chunk.stepName === 'AdversarialReviewer' && chunk.passed === false)).toBe(true);
    expect(progressChunks.some((chunk) => chunk.stepName === 'Implementer' && chunk.attempt === 2)).toBe(true);
    expect(finalSummary).toMatchObject({
      success: true,
      entity: 'line_run',
      action: 'finished',
      taskId: 'task-line-1',
      title: 'Build DAG engine',
      lineId,
      status: 'completed',
      output: 'Feature implemented and verified after rework',
      qualityGateBypasses: [],
    });
    expect(finalSummary.steps).toHaveLength(4);
    expect(finalSummary.comments).toHaveLength(1);
    liveEvents.onModuleDestroy();
  });

  it('create cancels cleanly on abortSignal during blocking Line execution', async () => {
    const liveEvents = new TaskLiveEventService(mockLogger);
    const lineId = '33333333-3333-4333-8333-333333333333';
    const abortedTasks: string[] = [];
    const cancelledTasks: string[] = [];
    const taskState = makeTask({ id: 'task-abort-1', agencyId: lineId, status: 'pending' });

    const abortRegistry = { abort: mock((id: string) => abortedTasks.push(id)) };
    const cancelTask = {
      execute: mock(async (id: string) => {
        cancelledTasks.push(id);
        taskState.status = 'cancelled';
        return taskState;
      }),
    };
    const executeTask = {
      execute: mock(async () => {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }),
    };

    const capability = new DotAgentsTaskCapabilityService(
      { findById: mock(async () => taskState) } as any,
      { execute: mock(async () => ({ task: taskState })) } as any,
      new WorkspaceToolsMappers(),
      undefined,
      executeTask as any,
      undefined,
      liveEvents,
      abortRegistry as any,
      cancelTask as any,
    ).build({ projectId: 'proj-1' }) as any;

    const controller = new AbortController();
    setTimeout(() => controller.abort(), 20);

    const chunks: any[] = [];
    for await (const chunk of capability.create(
      { lineId, input: 'Long line' },
      { projectId: 'proj-1', agentId: 'lilkagent', conversationId: 'conv-1', taskId: null },
      controller.signal,
    )) {
      chunks.push(chunk);
    }

    expect(abortedTasks).toEqual(['task-abort-1']);
    expect(cancelledTasks).toEqual(['task-abort-1']);
    expect(chunks.at(-1)).toMatchObject({
      success: false,
      entity: 'line_run',
      action: 'cancelled',
      taskId: 'task-abort-1',
      status: 'cancelled',
      aborted: true,
    });
    liveEvents.onModuleDestroy();
  });

  it('create blocks by default (without explicit wait) for Line tasks and honors includeSteps=false / includeComments=false', async () => {
    const liveEvents = new TaskLiveEventService(mockLogger);
    const lineId = '44444444-4444-4444-8444-444444444444';
    const taskState = makeTask({ id: 'task-wait-create', title: 'Sync delivery', agencyId: lineId, status: 'pending' });
    const executeTask = {
      execute: mock(async (taskId: string) => {
        taskState.status = 'completed';
        taskState.output = 'Completed synchronously via create default wait';
        liveEvents.publish(taskId, { source: 'task', kind: 'task.completed', type: 'done', taskId, status: 'completed' as any });
      }),
    };
    const capability = new DotAgentsTaskCapabilityService(
      { findById: mock(async () => taskState) } as any,
      { execute: mock(async () => ({ task: taskState })) } as any,
      new WorkspaceToolsMappers(),
      undefined,
      executeTask as any,
      undefined,
      liveEvents,
    ).build({ projectId: 'proj-1' }) as any;

    const chunks = await collectStream(
      capability.create(
        { lineId, title: 'Sync delivery', input: 'Run and wait', includeSteps: false, includeComments: false },
        { projectId: 'proj-1', agentId: 'lilkagent', conversationId: 'conv-1', taskId: null },
      ),
    );
    const result = chunks.at(-1) as any;

    expect(result).toMatchObject({
      success: true,
      entity: 'line_run',
      action: 'finished',
      taskId: 'task-wait-create',
      title: 'Sync delivery',
      status: 'completed',
      output: 'Completed synchronously via create default wait',
    });
    expect(result.steps).toBeUndefined();
    expect(result.comments).toBeUndefined();
    liveEvents.onModuleDestroy();
  });

  it('create blocks by default for direct agent tasks and times out cleanly when timeoutMs expires on Line tasks', async () => {
    const liveEvents = new TaskLiveEventService(mockLogger);
    const agentTask = makeTask({ id: 'task-agent-1', type: 'agent', title: 'Direct agent run', agencyId: null, status: 'running' });
    const createAgentTask = {
      execute: mock(async () => {
        setTimeout(() => {
          agentTask.status = 'completed';
          agentTask.output = 'Agent done';
          liveEvents.publish('task-agent-1', { source: 'task', kind: 'task.completed', type: 'done', taskId: 'task-agent-1', status: 'completed' as any });
        }, 15);
        return { task: agentTask };
      }),
    };
    const agentCap = new DotAgentsTaskCapabilityService(
      { findById: mock(async () => agentTask) } as any,
      createAgentTask as any,
      new WorkspaceToolsMappers(),
      undefined,
      undefined,
      undefined,
      liveEvents,
    ).build({ projectId: 'proj-1' }) as any;

    const agentChunks = await collectStream(
      agentCap.create(
        { agentId: 'agent-1', title: 'Direct agent run', input: 'Do quick task' },
        { projectId: 'proj-1', agentId: 'lilkagent', conversationId: 'conv-1', taskId: null },
      ),
    );
    expect(agentChunks.at(-1)).toMatchObject({
      success: true,
      entity: 'task',
      action: 'finished',
      id: 'task-agent-1',
      title: 'Direct agent run',
      status: 'completed',
      output: 'Agent done',
    });

    const slowLineTask = makeTask({ id: 'task-slow-line', title: 'Slow Line', status: 'running' });
    const slowCap = new DotAgentsTaskCapabilityService(
      { findById: mock(async () => slowLineTask) } as any,
      { execute: mock(async () => ({ task: slowLineTask })) } as any,
      new WorkspaceToolsMappers(),
      undefined,
      { execute: mock(async () => new Promise((resolve) => setTimeout(resolve, 400))) } as any,
      undefined,
      liveEvents,
    ).build({ projectId: 'proj-1' }) as any;

    const timedOutChunks = await collectStream(
      slowCap.create(
        { lineId: '11111111-1111-4111-8111-111111111111', title: 'Slow Line', input: 'Take a while', timeoutMs: 30 },
        { projectId: 'proj-1', agentId: 'lilkagent', conversationId: 'conv-1', taskId: null },
      ),
    );
    expect(timedOutChunks.at(-1)).toMatchObject({
      success: false,
      entity: 'line_run',
      action: 'timed_out',
      taskId: 'task-slow-line',
      title: 'Slow Line',
      timedOut: true,
    });
    liveEvents.onModuleDestroy();
  });

  it('waitForTask is event-driven via TaskLiveEventService, supports uncapped wait, and returns success=false on failed or timed_out', async () => {
    const liveEvents = new TaskLiveEventService(mockLogger);
    const runningTask = makeTask({ id: 'task-ev-1', status: 'running' });
    const findById = mock(async () => runningTask);
    const capability = new DotAgentsTaskCapabilityService(
      { findById } as any,
      {} as any,
      new WorkspaceToolsMappers(),
      undefined,
      undefined,
      undefined,
      liveEvents,
    ).build({ projectId: 'proj-1' }) as any;

    // 1. Event-driven failure resolution (with uncapped timeoutSeconds = undefined) -> success MUST be false!
    setTimeout(() => {
      runningTask.status = 'failed';
      runningTask.output = 'Station failed validation';
      runningTask.terminalOutcome = { status: 'failed', summary: 'Station failed validation', failureMessage: 'Station failed validation' };
      liveEvents.publish('task-ev-1', { source: 'task', kind: 'task.failed', type: 'error', taskId: 'task-ev-1', status: 'failed' as any });
    }, 15);

    const failedResult = await capability.waitForTask({ id: 'task-ev-1' });
    expect(failedResult).toMatchObject({
      success: false,
      entity: 'task',
      action: 'failed',
      id: 'task-ev-1',
      lineId: '11111111-1111-4111-8111-111111111111',
      status: 'failed',
      timedOut: false,
      error: 'Station failed validation',
    });

    // 2. Explicit positive timeout returns success: false and timedOut: true (NEVER success: true!)
    const stuckTask = makeTask({ id: 'task-stuck', status: 'running' });
    const stuckCap = new DotAgentsTaskCapabilityService(
      { findById: mock(async () => stuckTask) } as any,
      {} as any,
      new WorkspaceToolsMappers(),
      undefined,
      undefined,
      undefined,
      liveEvents,
    ).build({ projectId: 'proj-1' }) as any;

    const timedOutResult = await stuckCap.waitForTask({ taskId: 'task-stuck', timeoutSeconds: 1 });
    expect(timedOutResult).toMatchObject({
      success: false,
      entity: 'task',
      action: 'timed_out',
      id: 'task-stuck',
      timedOut: true,
    });
    liveEvents.onModuleDestroy();
  });

  it('exits waitForTask immediately (< 100ms) when abortSignal fires during a long poll', async () => {
    const runningTask = makeTask({ id: 'task-long', status: 'running', agencyId: 'line-1', input: 'long job' });
    const findById = mock(async () => runningTask);
    const capability = new DotAgentsTaskCapabilityService({ findById } as any, {} as any, new WorkspaceToolsMappers()).build({
      projectId: 'proj-1',
    }) as any;

    const controller = new AbortController();
    setTimeout(() => controller.abort(), 15);
    const startedAt = Date.now();
    const result = await capability.waitForTask('task-long', 60, 30, controller.signal);
    const elapsedMs = Date.now() - startedAt;

    expect(elapsedMs).toBeLessThan(100);
    expect(result).toMatchObject({
      success: false,
      entity: 'task',
      action: 'cancelled',
      id: 'task-long',
      status: 'running',
      timedOut: false,
      aborted: true,
    });
  });

  it('returns cancelled immediately when abortSignal is already aborted before waitForTask starts', async () => {
    const runningTask = makeTask({ id: 'task-pre-aborted', status: 'running', agencyId: 'line-1', input: 'job' });
    const findById = mock(async () => runningTask);
    const capability = new DotAgentsTaskCapabilityService({ findById } as any, {} as any, new WorkspaceToolsMappers()).build({
      projectId: 'proj-1',
    }) as any;

    const controller = new AbortController();
    controller.abort();
    const startedAt = Date.now();
    const result = await capability.waitForTask('task-pre-aborted', 60, 30, controller.signal);
    const elapsedMs = Date.now() - startedAt;

    expect(elapsedMs).toBeLessThan(50);
    expect(findById).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      success: false,
      entity: 'task',
      action: 'cancelled',
      id: 'task-pre-aborted',
      timedOut: false,
      aborted: true,
    });
  });

  it('listComments and postComments accept input.id as an alias for input.taskId', async () => {
    const task = makeTask({ id: 'task-comments-1', projectId: 'proj-1' });
    const taskComments = {
      list: mock(async () => ({ comments: [], nextCursor: null })),
      append: mock(async (payload: any) => ({
        id: 'comment-1',
        taskId: payload.taskId,
        authorId: payload.authorId,
        createdAt: new Date(),
      })),
    };
    const capability = new DotAgentsTaskCapabilityService(
      { findById: mock(async () => task) } as any,
      {} as any,
      new WorkspaceToolsMappers(),
      taskComments as any,
    ).build({ projectId: 'proj-1' }) as any;

    const listed = await capability.listComments({ id: 'task-comments-1' }, 'proj-1');
    const posted = await capability.postComments({ id: 'task-comments-1', body: 'Looks good' }, 'proj-1', 'agent-1');

    expect(listed.success).toBe(true);
    expect(listed.taskId).toBe('task-comments-1');
    expect(posted.success).toBe(true);
    expect(posted.taskId).toBe('task-comments-1');
  });

  it('passes abort signal from wait_for_task seed into context.lilka.tasks.waitForTask', () => {
    const waitSeed = DOTAGENTS_SCRIPT_TOOLS.find((tool) => tool.slug === 'wait_for_task');
    expect(waitSeed).toBeDefined();
    expect(waitSeed?.source).toContain('context.abortSignal ?? context.signal');
  });

  it('resolves global Lines by name in create_task both inside a project (fallback after project Lines) and at ~/ (projectId=null)', async () => {
    const projectLineId = '55555555-5555-4555-8555-555555555551';
    const globalLineId = '55555555-5555-4555-8555-555555555552';
    const foreignProjectLineId = '55555555-5555-4555-8555-555555555553';

    const agencyRepo = {
      findByProjectId: mock(async () => [{ id: projectLineId, name: 'SharedName', projectId: 'proj-1' }]),
      findAll: mock(async () => [
        { id: projectLineId, name: 'SharedName', projectId: 'proj-1' },
        { id: globalLineId, name: 'GlobalReviewLine', projectId: null },
        { id: '55555555-5555-4555-8555-555555555554', name: 'SharedName', projectId: null },
        { id: foreignProjectLineId, name: 'ForeignOnlyLine', projectId: 'proj-other' },
      ]),
    };

    const createdPayloads: any[] = [];
    const liveEvents = new TaskLiveEventService(mockLogger);
    const taskById = new Map<string, any>();
    const createTask = {
      execute: mock(async (payload: any) => {
        createdPayloads.push(payload);
        const task = makeTask({
          id: `task-${createdPayloads.length}`,
          agencyId: payload.agencyId,
          projectId: payload.projectId ?? null,
          status: 'completed',
          output: `ran:${payload.agencyId}`,
        });
        taskById.set(task.id, task);
        return { task };
      }),
    };
    const executeTask = {
      execute: mock(async (taskId: string) => {
        liveEvents.publish(taskId, { source: 'task', kind: 'task.completed', type: 'done', taskId, status: 'completed' as any });
      }),
    };

    const projectCapability = new DotAgentsTaskCapabilityService(
      { findById: mock(async (id: string) => taskById.get(id) ?? null) } as any,
      createTask as any,
      new WorkspaceToolsMappers(),
      undefined,
      executeTask as any,
      agencyRepo as any,
      liveEvents,
    ).build({ projectId: 'proj-1' }) as any;

    // 1. Inside a project: falls back to global Line by name when not in project
    const globalChunks: any[] = [];
    for await (const chunk of projectCapability.create(
      { lineId: 'GlobalReviewLine', input: 'Audit repo' },
      { projectId: 'proj-1', agentId: 'a-1', conversationId: 'c-1', taskId: null },
    )) {
      globalChunks.push(chunk);
    }
    expect(globalChunks.at(-1)).toMatchObject({ success: true, lineId: globalLineId, status: 'completed' });

    // 2. Inside a project: prefers project Line over global Line on name collision
    const projectChunks: any[] = [];
    for await (const chunk of projectCapability.create(
      { lineId: 'SharedName', input: 'Run project version' },
      { projectId: 'proj-1', agentId: 'a-1', conversationId: 'c-1', taskId: null },
    )) {
      projectChunks.push(chunk);
    }
    expect(projectChunks.at(-1)).toMatchObject({ success: true, lineId: projectLineId });

    // 3. Inside a project: rejects foreign project Line name
    await expect(async () => {
      for await (const _chunk of projectCapability.create(
        { lineId: 'ForeignOnlyLine', input: 'Should fail' },
        { projectId: 'proj-1', agentId: 'a-1', conversationId: 'c-1', taskId: null },
      )) {
        // noop
      }
    }).toThrow(/not found in the active project or global profile/i);

    // 4. At ~/ (projectId=null): resolves global Line and rejects project-owned Lines
    const homeCapability = new DotAgentsTaskCapabilityService(
      { findById: mock(async (id: string) => taskById.get(id) ?? null) } as any,
      createTask as any,
      new WorkspaceToolsMappers(),
      undefined,
      executeTask as any,
      agencyRepo as any,
      liveEvents,
    ).build({ projectId: null }) as any;

    const homeChunks: any[] = [];
    for await (const chunk of homeCapability.create(
      { lineId: 'GlobalReviewLine', input: 'Run globally' },
      { projectId: null, agentId: 'a-1', conversationId: 'c-1', taskId: null },
    )) {
      homeChunks.push(chunk);
    }
    expect(homeChunks.at(-1)).toMatchObject({ success: true, lineId: globalLineId });

    await expect(async () => {
      for await (const _chunk of homeCapability.create(
        { lineId: 'ForeignOnlyLine', input: 'Should fail at home' },
        { projectId: null, agentId: 'a-1', conversationId: 'c-1', taskId: null },
      )) {
        // noop
      }
    }).toThrow(/not found in the global profile/i);

    liveEvents.onModuleDestroy();
  });
});
