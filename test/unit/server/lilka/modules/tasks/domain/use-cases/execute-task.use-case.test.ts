import { describe, expect, it } from 'bun:test';
import { TaskCancelledError } from '@/server/lilka/tasks/domain/errors/task-cancelled.error';
import { TaskAbortRegistryService } from '@/server/lilka/tasks/domain/services/task-abort-registry.service';
import { CancelTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/cancel-task.use-case';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const abortRegistry = {
  register: () => new AbortController(),
  abort: () => {},
  unregister: () => {},
  isTimedOut: () => false,
  refreshTimeout: () => {},
};

const mockQualityGateEvaluator = {
  appendBypassSummary: (output: string, _bypasses: any[]) => output,
  updateLastCompletedStepOutput: (_stepExecutions: any[], _output: string) => {},
};

const mockStepPrep = {
  prepareExecutableSteps: (steps: any[]) => steps,
  rootExecutableSteps: (steps: any[]) => steps.filter((step) => !step.parentId).sort((a: any, b: any) => a.id.localeCompare(b.id)),
  flattenSteps: (steps: any[]) => steps,
  initializeAttemptCounters: (_stepExecutions: any[]) => new Map(),
  isExecutableStep: (step: any) => Boolean(step.agent?.id || step.subAgency?.id || step.parallelChildren?.length),
  executionCount: (step: any) => Math.max(1, step.numberOfReexecutions ?? 1),
  combineParallelOutputs: (_step: any, results: any[]) => results.map((r) => r.output).join('\n'),
};

const TERMINAL_STEPS = [
  { id: 'final', stepKind: 'final', order: 99 },
  { id: 'fail', stepKind: 'fail', order: 100 },
];

const withTerminalSteps = (steps: any[]) => [...steps, ...TERMINAL_STEPS];

const mockAgencyFinalStepService = {
  ensureTerminalSteps: async () => {},
  resolveFinalStepId: (steps: any[]) => steps.find((s) => s.stepKind === 'final')?.id ?? null,
  resolveFailStepId: (steps: any[]) => steps.find((s) => s.stepKind === 'fail')?.id ?? null,
} as any;

function routeTo(targetStepId: string, output: string, label?: string) {
  return {
    messageId: `m-${targetStepId}`,
    output,
    sendTasks: [{ instruction: output, targetStepId, ...(label ? { label } : {}) }],
  };
}

import { QualityGateEvaluator } from '@/server/lilka/tasks/domain/services/quality-gate-evaluator.service';
import { StepPreparationService } from '@/server/lilka/tasks/domain/services/step-preparation.service';
import { StepStateManager } from '@/server/lilka/tasks/domain/services/step-state-manager.service';
import { TaskCancellationHandler } from '@/server/lilka/tasks/domain/services/task-cancellation-handler.service';
import { TaskProgressPublisher } from '@/server/lilka/tasks/domain/services/task-progress-publisher.service';
import { TaskStepTraversalService } from '@/server/lilka/tasks/domain/services/task-step-traversal.service';

const logger = createPinoLoggerMock() as any;
const createLiveEvents = (events: any[] = []) =>
  ({
    registerTaskAgency: () => undefined,
    publishTask: (task: any) => events.push({ kind: 'task.updated', taskId: task.id, task }),
    publish: (_taskId: string, event: any) => events.push(event),
  }) as any;
const eventMapper = {
  stepStarted: (taskId: string, step: any, attempt: number) => ({ taskId, stepId: step.id, type: 'step-start', kind: 'step.started', attempt }),
  stepCompleted: (taskId: string, step: any, attempt: number) => ({ taskId, stepId: step.id, type: 'step-done', kind: 'step.completed', attempt }),
  stepFailed: (taskId: string, step: any, attempt: number, error: unknown) => ({
    taskId,
    stepId: step.id,
    type: 'error',
    kind: 'step.failed',
    attempt,
    error: error instanceof Error ? error.message : String(error),
  }),
  qualityGateResult: (taskId: string, step: any, result: any, attempt: number) => ({
    taskId,
    stepId: step.id,
    type: 'quality-gate-result',
    kind: 'step.quality_gate.result',
    attempt,
    passed: result.passed,
    feedback: result.feedback,
  }),
} as any;
const stepPrep = new StepPreparationService();
const qualityGateEvaluator = new QualityGateEvaluator();

const createTaskStepTraversal = (messageService: any, agencyService: any, options?: { abortRegistry?: any; terminalPublisher?: any }) => {
  const currentAbortRegistry = options?.abortRegistry || abortRegistry;
  const currentCancellationHandler = new TaskCancellationHandler(logger, currentAbortRegistry as any);
  const liveEvents = options?.terminalPublisher || createLiveEvents();
  const publisher = new TaskProgressPublisher(liveEvents, eventMapper);
  const state = new StepStateManager(publisher, currentAbortRegistry as any);
  return new TaskStepTraversalService(
    messageService,
    agencyService,
    currentCancellationHandler,
    publisher,
    stepPrep,
    state,
    qualityGateEvaluator,
    mockAgencyFinalStepService,
    logger,
  );
};

describe('ExecuteTaskUseCase', () => {
  let msgService: any;
  let agencyService: any;
  it('does not execute non-pending tasks', async () => {
    let executeCalled = false;

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ id: 't-1', status: 'completed', agency: { id: 'a-1' } }),
        save: async () => {
          executeCalled = true;
        },
        updateExecutionState: async () => {
          executeCalled = true;
        },
      } as any,
      {
        generateStepMessage: async () => {
          return { messageId: 'm-1', output: '' };
        },
      } as any,
      {
        queryAgencyById: async () => ({
          id: 'a-1',
          steps: [],
        }),
      } as any,
      {
        notifyUpdated: async () => {},
        notifyCompleted: async () => {},
      } as any,
      abortRegistry as any,
      createLiveEvents(),
      mockQualityGateEvaluator as any,
      mockStepPrep as any,
      createTaskStepTraversal(msgService, agencyService, { terminalPublisher: createLiveEvents() }),
      mockAgencyFinalStepService,
    );

    await useCase.execute('t-1');
    expect(executeCalled).toBe(false);
  });

  it('persists final output when task completes', async () => {
    const task = {
      id: 't-1',
      status: 'pending' as any,
      type: 'agent',
      agentId: 'agent-1',
      input: 'hello',
      output: null,
    } as any;
    const persistedStates: Array<{ status: string; output: string | null }> = [];
    msgService = {
      generateStepMessage: async () => {
        return { messageId: 'm-1', output: 'Hello World!' };
      },
    };
    agencyService = {
      queryAgencyById: async () => null,
    };

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ ...task }),
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status as any;
          task.output = output ?? null;
          persistedStates.push({ status, output: output ?? null });
        },
        update: async () => {},
        updateExecutionMetrics: async () => {},
        resetForRetry: async () => {},
      } as any,
      msgService as any,
      agencyService as any,
      {
        notifyUpdated: async () => {},
        notifyCompleted: async () => {},
      } as any,
      abortRegistry as any,
      createLiveEvents(),
      mockQualityGateEvaluator as any,
      mockStepPrep as any,
      createTaskStepTraversal(msgService, agencyService, { terminalPublisher: createLiveEvents() }),
      mockAgencyFinalStepService,
    );

    await useCase.execute(task.id);

    expect(persistedStates).toContainEqual({ status: 'completed', output: 'Hello World!' });
  });

  for (const type of ['agent', 'command']) {
    for (const outcome of [
      { label: 'failure', error: new Error('provider failed'), status: 'failed' },
      { label: 'cancellation', error: new TaskCancelledError(), status: 'cancelled' },
    ]) {
      it(`discards stale ${type} visits before ${outcome.label} without replaying completed records`, async () => {
        const completed = { stepId: 'agent:agent-1', input: 'prior mission', output: 'prior effect', status: 'completed', attempt: 1 };
        const task: any = {
          id: `resume-${type}-${outcome.label}`,
          type,
          status: 'pending',
          agentId: 'agent-1',
          commandId: 'command-1',
          input: 'current mission',
          stepExecutions: [completed, { ...completed, input: 'current mission', output: undefined, status: 'running' }],
        };
        const repo = {
          findById: async () => ({ ...task }),
          update: async (input: any) => Object.assign(task, input),
          updateExecutionState: async (_id: string, status: string, output?: string | null) => {
            task.status = status;
            task.output = output;
          },
          updateExecutionMetrics: async () => {},
          findByDependsOnTaskId: async () => [],
          findBySpawnedByTaskId: async () => [],
        };
        const notifier = { notifyUpdated: async () => {}, notifyCompleted: async () => {}, notifyFailed: async () => {} };
        const cancel = new CancelTaskUseCase(repo as any, createLiveEvents(), abortRegistry as any, notifier as any, createPinoLoggerMock() as any);
        let calls = 0;
        const messages = {
          generateStepMessage: async () => {
            calls++;
            if (outcome.status === 'cancelled') await cancel.execute(task.id);
            throw outcome.error;
          },
        };
        const useCase = new ExecuteTaskUseCase(
          createPinoLoggerMock() as any,
          repo as any,
          messages as any,
          { queryAgencyById: async () => null } as any,
          { notifyUpdated: async () => {}, notifyCompleted: async () => {}, notifyFailed: async () => {} } as any,
          abortRegistry as any,
          createLiveEvents(),
          mockQualityGateEvaluator as any,
          mockStepPrep as any,
          createTaskStepTraversal(messages, {}, { terminalPublisher: createLiveEvents() }),
          mockAgencyFinalStepService,
          undefined as any,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          { validate: async () => {} } as any,
        );
        await useCase.execute(task.id);
        expect(task.status).toBe(outcome.status);
        expect(task.stepExecutions.some((visit: any) => visit.status === 'running')).toBe(false);
        expect(task.stepExecutions).toHaveLength(2);
        expect(task.stepExecutions[0]).toEqual(completed);
        expect(task.stepExecutions[1]).toMatchObject({ input: 'current mission', status: 'failed', output: outcome.error.message });
        expect(calls).toBe(1);
      });
    }
  }

  it('executes command tasks through their selected agent and forwards commandId', async () => {
    const task = {
      id: 't-command',
      status: 'pending' as any,
      type: 'command',
      agentId: 'agent-1',
      projectId: 'project-1',
      commandId: 'command-1',
      input: 'production',
      context: { currentPath: '/tmp/lilka-command-test' },
      output: null,
    } as any;
    const calls: any[] = [];
    msgService = { generateStepMessage: async (input: any) => (calls.push(input), { messageId: 'm-1', output: 'deployed' }) };
    agencyService = { queryAgencyById: async () => null };
    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ ...task }),
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status;
          task.output = output ?? null;
        },
        update: async () => {},
        updateExecutionMetrics: async () => {},
        resetForRetry: async () => {},
      } as any,
      msgService as any,
      agencyService as any,
      { notifyUpdated: async () => {}, notifyCompleted: async () => {} } as any,
      abortRegistry as any,
      createLiveEvents(),
      mockQualityGateEvaluator as any,
      mockStepPrep as any,
      createTaskStepTraversal(msgService, agencyService, { terminalPublisher: createLiveEvents() }),
      mockAgencyFinalStepService,
    );

    const result = await (useCase as any).runExecution(task, { tokensIn: 0, tokensOut: 0, costUsd: null }, new AbortController().signal);
    expect(result.text).toBe('deployed');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ taskId: 't-command', projectId: 'project-1', commandId: 'command-1', agentId: 'agent-1', input: 'production' });
  });

  it('iterates agency steps calling messageService.generateStepMessage per step', async () => {
    const task = {
      id: 't-1',
      status: 'pending' as any,
      input: 'initial input',
      output: null,
      agencyId: 'a-1',
      agency: { id: 'a-1' },
    } as any;

    const streamCalls: any[] = [];
    const publishedChunks: any[] = [];
    msgService = {
      generateStepMessage: async (input: any) => {
        streamCalls.push(input);
        const output = `output-from-${input.stepId}`;
        if (input.stepId === 's-1') {
          return routeTo('s-2', output);
        }
        return routeTo('final', output, 'concluído');
      },
    };
    agencyService = {
      queryAgencyById: async () => ({
        id: 'a-1',
        entryStepId: 's-1',
        steps: withTerminalSteps([
          { id: 's-1', order: 0, agent: { id: 'agent-1' } },
          { id: 's-2', order: 1, agent: { id: 'agent-2' } },
        ]),
      }),
    };

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ ...task }),
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status as any;
          task.output = output ?? null;
        },
        update: async () => {},
        updateExecutionMetrics: async () => {},
        resetForRetry: async () => {},
      } as any,
      msgService as any,
      agencyService as any,
      {
        notifyUpdated: async () => {},
        notifyCompleted: async () => {},
      } as any,
      abortRegistry as any,
      createLiveEvents(publishedChunks),
      mockQualityGateEvaluator as any,
      mockStepPrep as any,
      createTaskStepTraversal(msgService, agencyService, { terminalPublisher: createLiveEvents() }),
      mockAgencyFinalStepService,
    );

    await useCase.execute(task.id);

    expect(streamCalls).toHaveLength(2);
    expect(streamCalls[0].stepId).toBe('s-1');
    expect(streamCalls[0].taskId).toBe('t-1');
    expect(streamCalls[1].stepId).toBe('s-2');
    expect(streamCalls[1].taskId).toBe('t-1');
    // Second step receives a structured <previous_station_handoff> containing output of first step
    expect(streamCalls[1].input).toContain('<previous_station_handoff>');
    expect(streamCalls[1].input).toContain('output-from-s-1');
    expect(task.output).toBe('[concluído] output-from-s-2');
  });

  it('restricts agency execution to hook stepIds when workflowMode is simple', async () => {
    const task = {
      id: 't-hook',
      status: 'pending' as any,
      input: 'hook input',
      output: null,
      agencyId: 'a-1',
      agency: { id: 'a-1' },
      triggerExecution: {
        workflowMode: 'simple',
        stepIds: ['s-2', 's-3'],
      },
    } as any;

    const streamCalls: any[] = [];
    msgService = {
      generateStepMessage: async (input: any) => {
        streamCalls.push(input);
        const output = `output-from-${input.stepId}`;
        if (input.stepId === 's-2') return routeTo('s-3', output);
        return routeTo('final', output, 'concluído');
      },
    };
    agencyService = {
      queryAgencyById: async () => ({
        id: 'a-1',
        entryStepId: 's-1',
        steps: withTerminalSteps([
          { id: 's-1', name: 'Step 1', order: 0, agent: { id: 'agent-1' }, allowedNextStepIds: ['s-2'] },
          { id: 's-2', name: 'Step 2', order: 1, agent: { id: 'agent-2' }, allowedNextStepIds: ['s-1', 's-3'] },
          { id: 's-3', name: 'Step 3', order: 2, agent: { id: 'agent-3' }, allowedNextStepIds: ['s-1'] },
        ]),
      }),
    };

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ ...task }),
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status as any;
          task.output = output ?? null;
        },
        update: async () => {},
        updateExecutionMetrics: async () => {},
        resetForRetry: async () => {},
      } as any,
      msgService as any,
      agencyService as any,
      { notifyUpdated: async () => {}, notifyCompleted: async () => {} } as any,
      abortRegistry as any,
      createLiveEvents(),
      mockQualityGateEvaluator as any,
      mockStepPrep as any,
      createTaskStepTraversal(msgService, agencyService, { terminalPublisher: createLiveEvents() }),
      mockAgencyFinalStepService,
    );

    await useCase.execute(task.id);

    expect(streamCalls.map((call) => call.stepId)).toEqual(['s-2', 's-3']);
    expect(task.output).toBe('[concluído] output-from-s-3');
  });

  it('records every loop iteration as a distinct step attempt', async () => {
    const task = {
      id: 't-1',
      status: 'pending' as any,
      input: 'ideia inicial',
      output: null,
      agencyId: 'a-1',
      agency: { id: 'a-1' },
      stepExecutions: [],
    } as any;

    const streamCalls: any[] = [];
    msgService = {
      generateStepMessage: async (input: any) => {
        streamCalls.push(input);
        const output = `${input.input} -> refinado ${streamCalls.length}`;
        if (streamCalls.length < 3) {
          return { messageId: `m-${input.stepId}`, output };
        }
        return routeTo('final', output, 'concluído');
      },
    };
    agencyService = {
      queryAgencyById: async () => ({
        id: 'a-1',
        entryStepId: 'refine',
        steps: withTerminalSteps([{ id: 'refine', name: 'Refinar ideia', order: 0, numberOfReexecutions: 3, agent: { id: 'refiner-agent', name: 'Refiner' } }]),
      }),
    };

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ ...task }),
        update: async (input: any) => {
          if (input.stepId) task.stepId = input.stepId;
          if (input.completedStepIds) task.completedStepIds = input.completedStepIds;
          if (input.stepExecutions) task.stepExecutions = input.stepExecutions;
        },
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status as any;
          task.output = output ?? null;
        },
        updateExecutionMetrics: async () => {},
      } as any,
      msgService as any,
      agencyService as any,
      {
        notifyUpdated: async () => {},
        notifyCompleted: async () => {},
      } as any,
      abortRegistry as any,
      createLiveEvents(),
      mockQualityGateEvaluator as any,
      mockStepPrep as any,
      createTaskStepTraversal(msgService, agencyService, { terminalPublisher: createLiveEvents() }),
      mockAgencyFinalStepService,
    );

    await useCase.execute(task.id);

    expect(streamCalls).toHaveLength(3);
    expect(streamCalls[1].input).toContain('refinado 1');
    expect(streamCalls[2].input).toContain('refinado 2');
    expect(task.output).toContain('refinado 3');
    expect(task.stepExecutions.filter((record: any) => record.stepId === 'refine').map((record: any) => record.attempt)).toEqual([1, 2, 3]);
    expect(task.stepExecutions.filter((record: any) => record.stepId === 'refine').map((record: any) => record.output)).toEqual([
      'ideia inicial -> refinado 1',
      'ideia inicial -> refinado 1 -> refinado 2',
      'ideia inicial -> refinado 1 -> refinado 2 -> refinado 3',
    ]);
  });

  it('executes sub-agencies and records the parent and nested step history', async () => {
    const task = {
      id: 't-1',
      status: 'pending' as any,
      input: 'briefing',
      output: null,
      agencyId: 'root-agency',
      agency: { id: 'root-agency' },
      stepExecutions: [],
    } as any;

    const streamCalls: any[] = [];
    const agencies: Record<string, any> = {
      'root-agency': {
        id: 'root-agency',
        entryStepId: 'delegate',
        steps: withTerminalSteps([
          { id: 'delegate', name: 'Delegar', order: 0, allowedNextStepIds: ['final'], subAgency: { id: 'sub-agency', name: 'Sub agência' } },
        ]),
      },
      'sub-agency': {
        id: 'sub-agency',
        entryStepId: 'sub-step',
        steps: withTerminalSteps([{ id: 'sub-step', name: 'Executar subagência', order: 0, agent: { id: 'sub-agent', name: 'Sub Agent' } }]),
      },
    };
    msgService = {
      generateStepMessage: async (input: any) => {
        streamCalls.push(input);
        const output = `sub output: ${input.input}`;
        return routeTo('final', output, 'concluído');
      },
    };
    agencyService = {
      queryAgencyById: async (id: string) => agencies[id] ?? null,
    };

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ ...task }),
        update: async (input: any) => {
          if (input.stepId) task.stepId = input.stepId;
          if (input.completedStepIds) task.completedStepIds = input.completedStepIds;
          if (input.stepExecutions) task.stepExecutions = input.stepExecutions;
        },
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status as any;
          task.output = output ?? null;
        },
        updateExecutionMetrics: async () => {},
      } as any,
      msgService as any,
      agencyService as any,
      {
        notifyUpdated: async () => {},
        notifyCompleted: async () => {},
      } as any,
      abortRegistry as any,
      createLiveEvents(),
      mockQualityGateEvaluator as any,
      mockStepPrep as any,
      createTaskStepTraversal(msgService, agencyService, { terminalPublisher: createLiveEvents() }),
      mockAgencyFinalStepService,
    );

    await useCase.execute(task.id);

    expect(streamCalls.map((call) => call.stepId)).toEqual(['sub-step']);
    expect(task.output).toBe('[concluído] sub output: briefing');
    expect(task.stepExecutions.map((record: any) => record.stepId)).toEqual(expect.arrayContaining(['delegate', 'sub-step']));
    // The wrapper records the returned content; the root terminal applies its outcome label.
    expect(task.stepExecutions.find((record: any) => record.stepId === 'delegate')?.output).toBe('sub output: briefing');
  });

  it('runs parallel child agents concurrently and combines their outputs', async () => {
    const task = {
      id: 't-1',
      status: 'pending' as any,
      input: 'base',
      output: null,
      agencyId: 'a-1',
      agency: { id: 'a-1' },
      stepExecutions: [],
    } as any;

    const started: string[] = [];

    const waitForBothBranches = async () => {
      const deadline = Date.now() + 300;
      while (started.length < 2 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      if (started.length < 2) throw new Error('parallel branches did not overlap');
    };
    msgService = {
      generateStepMessage: async (input: any) => {
        const agentId = input.stepId === 'branch-a' ? 'agent-a' : 'agent-b';
        started.push(agentId);
        await waitForBothBranches();
        const output = `out:${agentId}`;
        return routeTo('final', output, 'concluído');
      },
    };
    agencyService = {
      queryAgencyById: async () => ({
        id: 'a-1',
        entryStepId: 'parallel',
        steps: withTerminalSteps([
          {
            id: 'parallel',
            name: 'Paralelo',
            order: 0,
            allowedNextStepIds: ['final'],
            parallelChildren: [
              { id: 'branch-a', name: 'Branch A', order: 0, parentId: 'parallel', agent: { id: 'agent-a', name: 'A' } },
              { id: 'branch-b', name: 'Branch B', order: 1, parentId: 'parallel', agent: { id: 'agent-b', name: 'B' } },
            ],
          },
        ]),
      }),
    };

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ ...task }),
        update: async (input: any) => {
          if (input.stepId) task.stepId = input.stepId;
          if (input.completedStepIds) task.completedStepIds = input.completedStepIds;
          if (input.stepExecutions) task.stepExecutions = input.stepExecutions;
        },
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status as any;
          task.output = output ?? null;
        },
        updateExecutionMetrics: async () => {},
      } as any,
      msgService as any,
      agencyService as any,
      {
        notifyUpdated: async () => {},
        notifyCompleted: async () => {},
      } as any,
      abortRegistry as any,
      createLiveEvents(),
      mockQualityGateEvaluator as any,
      mockStepPrep as any,
      createTaskStepTraversal(msgService, agencyService, { terminalPublisher: createLiveEvents() }),
      mockAgencyFinalStepService,
    );

    await useCase.execute(task.id);

    expect(started.sort()).toEqual(['agent-a', 'agent-b']);
    expect(task.output).toContain('[Branch A]');
    expect(task.output).toContain('out:agent-a');
    expect(task.output).toContain('[Branch B]');
    expect(task.output).toContain('out:agent-b');
    expect(task.stepExecutions.map((record: any) => record.stepId)).toEqual(expect.arrayContaining(['parallel', 'branch-a', 'branch-b']));
  });

  it('aborts sibling parallel branches when one branch fails', async () => {
    const task = {
      id: 't-1',
      status: 'pending' as any,
      input: 'base',
      output: null,
      agencyId: 'a-1',
      agency: { id: 'a-1' },
      stepExecutions: [],
    } as any;

    const registry = new TaskAbortRegistryService(createPinoLoggerMock() as any);
    const started: string[] = [];
    let slowBranchSawAbort = false;

    const waitForBothBranches = async () => {
      const deadline = Date.now() + 300;
      while (started.length < 2 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      if (started.length < 2) throw new Error('parallel branches did not overlap');
    };
    msgService = {
      generateStepMessage: async (input: any) => {
        const agentId = input.stepId === 'branch-fail' ? 'agent-fail' : 'agent-slow';
        started.push(agentId);
        await waitForBothBranches();
        if (agentId === 'agent-fail') {
          throw new Error('branch exploded');
        }
        await new Promise((_resolve, reject) => {
          input.abortSignal.addEventListener(
            'abort',
            () => {
              slowBranchSawAbort = true;
              reject(new Error('aborted'));
            },
            { once: true },
          );
        });
        return { messageId: `m-${input.stepId}`, output: 'never' };
      },
    };
    agencyService = {
      queryAgencyById: async () => ({
        id: 'a-1',
        entryStepId: 'parallel',
        steps: withTerminalSteps([
          {
            id: 'parallel',
            name: 'Paralelo',
            order: 0,
            parallelChildren: [
              { id: 'branch-fail', name: 'Branch Fail', order: 0, parentId: 'parallel', agent: { id: 'agent-fail', name: 'Fail' } },
              { id: 'branch-slow', name: 'Branch Slow', order: 1, parentId: 'parallel', agent: { id: 'agent-slow', name: 'Slow' } },
            ],
          },
        ]),
      }),
    };

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ ...task }),
        update: async (input: any) => {
          if (input.stepId) task.stepId = input.stepId;
          if (input.completedStepIds) task.completedStepIds = input.completedStepIds;
          if (input.stepExecutions) task.stepExecutions = input.stepExecutions;
        },
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status as any;
          task.output = output ?? null;
        },
        updateExecutionMetrics: async () => {},
      } as any,
      msgService as any,
      agencyService as any,
      {
        notifyUpdated: async () => {},
        notifyCompleted: async () => {},
      } as any,
      registry as any,
      createLiveEvents(),
      mockQualityGateEvaluator as any,
      mockStepPrep as any,
      createTaskStepTraversal(msgService, agencyService, { abortRegistry: registry }),
      mockAgencyFinalStepService,
    );

    await useCase.execute(task.id);

    expect(task.status).toBe('failed');
    expect(task.output).toBe('branch exploded');
    expect(slowBranchSawAbort).toBe(true);
    expect(task.stepExecutions.find((record: any) => record.stepId === 'branch-fail')?.status).toBe('failed');
    expect(task.stepExecutions.find((record: any) => record.stepId === 'branch-slow')?.status).toBe('running');
    expect(task.stepExecutions.find((record: any) => record.stepId === 'parallel')?.status).toBe('failed');
  });

  it('emits task.updated event when status changes during execution', async () => {
    const task = { id: 't-1', status: 'pending' as any, output: null, agencyId: 'a-1', agency: { id: 'a-1' } } as any;
    const emittedEvents: string[] = [];
    msgService = {
      generateStepMessage: async () => {
        return routeTo('final', 'Hi', 'concluído');
      },
    };
    agencyService = {
      queryAgencyById: async () => ({
        id: 'a-1',
        entryStepId: 's-1',
        steps: withTerminalSteps([{ id: 's-1', order: 0, agent: { id: 'agent-1' } }]),
      }),
    };

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ ...task }),
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status as any;
          task.output = output ?? null;
        },
        update: async () => {},
        updateExecutionMetrics: async () => {},
      } as any,
      msgService as any,
      agencyService as any,
      {
        notifyUpdated: async () => {
          emittedEvents.push('task.updated');
        },
        notifyCompleted: async () => {
          emittedEvents.push('task.completed');
        },
      } as any,
      abortRegistry as any,
      createLiveEvents(),
      mockQualityGateEvaluator as any,
      mockStepPrep as any,
      createTaskStepTraversal(msgService, agencyService, {
        terminalPublisher: createLiveEvents(),
      }),
      mockAgencyFinalStepService,
    );

    await useCase.execute(task.id);
    expect(emittedEvents).toContain('task.updated');
    expect(emittedEvents).toContain('task.completed');
  });

  it('does not publish model chunks through task live events', async () => {
    const task = {
      id: 't-1',
      status: 'pending' as any,
      input: 'initial input',
      output: null,
      agencyId: 'a-1',
      agency: { id: 'a-1' },
      stepExecutions: [],
    } as any;
    const events: any[] = [];
    const repo = {
      findById: async () => ({ ...task }),
      updateExecutionState: async (_id: string, status: string, output?: string | null) => {
        task.status = status as any;
        if (output !== undefined) task.output = output;
      },
      update: async (input: any) => {
        if (input.stepExecutions) task.stepExecutions = input.stepExecutions;
        if (input.completedStepIds) task.completedStepIds = input.completedStepIds;
        return { ...task };
      },
      updateExecutionMetrics: async () => {},
    };
    const liveEvents = createLiveEvents(events);
    msgService = {
      generateStepMessage: async (input: any) => {
        input.onChunk?.({ type: 'text-delta', text: 'leak' });
        input.onChunk?.({ type: 'tool-call', toolName: 'read_file', input: { path: 'a.ts' } });
        return routeTo('final', 'done', 'concluído');
      },
    };
    agencyService = {
      queryAgencyById: async () => ({
        id: 'a-1',
        entryStepId: 's-1',
        steps: withTerminalSteps([{ id: 's-1', name: 'Draft', order: 0, agent: { id: 'agent-1' } }]),
      }),
    };

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      repo as any,
      msgService as any,
      agencyService as any,
      {
        notifyUpdated: async () => {},
        notifyCompleted: async () => {},
      } as any,
      abortRegistry as any,
      liveEvents,
      mockQualityGateEvaluator as any,
      mockStepPrep as any,
      createTaskStepTraversal(msgService, agencyService, {
        terminalPublisher: liveEvents,
      }),
      mockAgencyFinalStepService,
    );

    await useCase.execute(task.id);

    expect(events.some((event) => event.type === 'text-delta')).toBe(false);
    expect(events.some((event) => event.type === 'tool-call')).toBe(false);
    expect(events.some((event) => event.kind === 'step.message.finished')).toBe(false);
    expect(events.some((event) => event.type === 'step-start')).toBe(true);
    expect(events.some((event) => event.type === 'step-done')).toBe(true);
  });

  it('keeps a running task cancelled when cancellation aborts execution', async () => {
    const task = {
      id: 't-1',
      status: 'pending' as any,
      input: 'initial input',
      output: null,
      agencyId: 'a-1',
      agency: { id: 'a-1' },
      stepExecutions: [],
    } as any;
    const registry = new TaskAbortRegistryService(createPinoLoggerMock() as any);
    const events: any[] = [];
    const statusWrites: Array<{ status: string; output: string | null }> = [];
    const stepExecutionWrites: any[] = [];
    const repo = {
      findById: async () => ({ ...task }),
      updateExecutionState: async (_id: string, status: string, output?: string | null) => {
        task.status = status as any;
        if (output !== undefined) task.output = output;
        statusWrites.push({ status, output: output ?? null });
      },
      update: async (input: any) => {
        if (input.stepId) task.stepId = input.stepId;
        if (input.completedStepIds) task.completedStepIds = input.completedStepIds;
        if (input.stepExecutions) {
          task.stepExecutions = input.stepExecutions;
          stepExecutionWrites.push(...input.stepExecutions);
        }
        return { ...task };
      },
      updateExecutionMetrics: async () => {},
    };
    const liveEvents = createLiveEvents(events);
    const notifier = {
      notifyUpdated: async () => {},
      notifyCompleted: async () => {},
    };
    const cancelUseCase = new CancelTaskUseCase(repo as any, liveEvents, registry, notifier as any, createPinoLoggerMock() as any);
    let cancelRequested = false;
    msgService = {
      generateStepMessage: async () => {
        if (!cancelRequested) {
          cancelRequested = true;
          await cancelUseCase.execute(task.id);
        }
        await new Promise(() => {});
        return { messageId: 'm-1', output: 'should not complete' };
      },
    };
    agencyService = {
      queryAgencyById: async () => ({
        id: 'a-1',
        entryStepId: 's-1',
        steps: withTerminalSteps([{ id: 's-1', order: 0, agent: { id: 'agent-1' } }]),
      }),
    };

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      repo as any,
      msgService as any,
      agencyService as any,
      notifier as any,
      registry as any,
      liveEvents,
      mockQualityGateEvaluator as any,
      mockStepPrep as any,
      createTaskStepTraversal(msgService, agencyService, {
        abortRegistry: registry,
        terminalPublisher: liveEvents,
      }),
      mockAgencyFinalStepService,
    );

    await useCase.execute(task.id);

    expect(task.status).toBe('cancelled');
    expect(task.output).toBe('Cancelada pelo usuário');
    // In production the atomic lease claim performs the pending → running
    // transition; this unit double intentionally exercises the legacy fallback.
    expect(statusWrites.map((write) => write.status)).toEqual(['cancelled']);
    expect(events).toContainEqual({
      source: 'task',
      kind: 'task.cancelled',
      type: 'done',
      taskId: task.id,
      status: 'cancelled',
    });
    expect(events.some((event) => event.kind === 'task.failed')).toBe(false);
    expect(events.some((event) => event.kind === 'step.failed')).toBe(false);
    expect(stepExecutionWrites.some((record) => record.status === 'failed')).toBe(false);
  });

  it('fails the task when the hard execution timeout aborts a stuck stream', async () => {
    const task = { id: 't-1', status: 'pending' as any, input: 'initial input', output: null, agencyId: 'a-1', agency: { id: 'a-1' } } as any;
    const registry = new TaskAbortRegistryService(createPinoLoggerMock() as any);
    const shortTimeoutRegistry = {
      register: (taskId: string) => registry.register(taskId, 5),
      abort: (taskId: string) => registry.abort(taskId),
      unregister: (taskId: string) => registry.unregister(taskId),
      isTimedOut: (taskId: string) => registry.isTimedOut(taskId),
    };
    const terminalChunks: any[] = [];
    msgService = {
      generateStepMessage: async () => {
        await new Promise(() => {});
        return { messageId: 'm-1', output: '' };
      },
    };
    agencyService = {
      queryAgencyById: async () => ({
        id: 'a-1',
        entryStepId: 's-1',
        steps: withTerminalSteps([{ id: 's-1', order: 0, agent: { id: 'agent-1' } }]),
      }),
    };

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ ...task }),
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status as any;
          task.output = output ?? null;
        },
        update: async () => {},
        updateExecutionMetrics: async () => {},
      } as any,
      msgService as any,
      agencyService as any,
      {
        notifyUpdated: async () => {},
        notifyCompleted: async () => {},
      } as any,
      shortTimeoutRegistry as any,
      createLiveEvents(terminalChunks),
      mockQualityGateEvaluator as any,
      mockStepPrep as any,
      createTaskStepTraversal(msgService, agencyService, { abortRegistry: registry }),
      mockAgencyFinalStepService,
    );

    await useCase.execute(task.id);

    expect(task.status).toBe('failed');
    expect(terminalChunks).toContainEqual(
      expect.objectContaining({ taskId: task.id, source: 'task', kind: 'task.failed', type: 'error', error: 'Task execution timed out' }),
    );
  });

  it('keeps a dependent task pending without acquiring a lease until its dependency completes', async () => {
    const task = {
      id: 'dependent',
      status: 'pending',
      dependsOnTaskId: 'upstream',
      agencyId: 'a-1',
    } as any;
    let leaseClaims = 0;
    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async (id: string) => (id === task.id ? { ...task } : { id: 'upstream', status: 'running' }),
        claimPendingExecutionLease: async () => {
          leaseClaims += 1;
          return true;
        },
      } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      createLiveEvents([]),
      mockQualityGateEvaluator as any,
      mockStepPrep as any,
      {} as any,
      mockAgencyFinalStepService,
    );

    await useCase.execute(task.id);

    expect(task.status).toBe('pending');
    expect(leaseClaims).toBe(0);
  });

  it('omits the worktree preservation suffix when running directly on an active checkout and includes it for managed worktrees', async () => {
    const { mkdtemp, rm, writeFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { ExecHelper } = await import('@/server/shared/helpers/exec.helper');
    const dir = await mkdtemp(join(tmpdir(), 'lilka-exec-worktree-'));
    try {
      await ExecHelper.execFile('git', ['init'], { cwd: dir });
      await ExecHelper.execFile('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
      await ExecHelper.execFile('git', ['config', 'user.name', 'Test User'], { cwd: dir });
      await writeFile(join(dir, 'README.md'), 'hi\n', 'utf8');
      await ExecHelper.execFile('git', ['add', '.'], { cwd: dir });
      await ExecHelper.execFile('git', ['commit', '-m', 'init'], { cwd: dir });

      const useCase = new ExecuteTaskUseCase(
        createPinoLoggerMock() as any,
        { update: async () => {} } as any,
        {} as any,
        {} as any,
        {} as any,
        abortRegistry as any,
        createLiveEvents([]),
        mockQualityGateEvaluator as any,
        mockStepPrep as any,
        {} as any,
        mockAgencyFinalStepService,
        {} as any,
      );

      const direct = await (useCase as any).finalizeWorktreeExecution(
        { id: 't-direct' },
        { path: dir, branch: 'main', repoPath: dir, baseBranch: 'main', managed: false, members: [{ path: dir, managed: false }] },
        { executionAttemptId: 'r1', executionOutput: 'done', terminalStatus: 'completed', usage: { tokensIn: 0, tokensOut: 0, costUsd: null } },
      );
      expect(direct.outputSuffix).toBe('');

      const isolated = await (useCase as any).finalizeWorktreeExecution(
        { id: 't-isolated' },
        { path: dir, branch: 'lilka/t1', repoPath: dir, baseBranch: 'main', managed: true, members: [{ path: dir, managed: true }] },
        { executionAttemptId: 'r2', executionOutput: 'done', terminalStatus: 'completed', usage: { tokensIn: 0, tokensOut: 0, costUsd: null } },
      );
      expect(isolated.outputSuffix).toContain(`[Lilka] Workspace mantido em ${dir}`);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
