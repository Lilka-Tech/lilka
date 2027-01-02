import { describe, expect, it } from 'bun:test';
import { GenerateTaskStepMessageUseCase } from '@/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case';
import { QualityGateEvaluator } from '@/server/lilka/tasks/domain/services/quality-gate-evaluator.service';
import { StepPreparationService } from '@/server/lilka/tasks/domain/services/step-preparation.service';
import { StepStateManager } from '@/server/lilka/tasks/domain/services/step-state-manager.service';
import { TaskCancellationHandler } from '@/server/lilka/tasks/domain/services/task-cancellation-handler.service';
import { TaskProgressPublisher } from '@/server/lilka/tasks/domain/services/task-progress-publisher.service';
import { TaskStepTraversalService } from '@/server/lilka/tasks/domain/services/task-step-traversal.service';
import type { TaskStepMessageInput } from '@/server/lilka/tasks/domain/types/task.types';
import type { ExecutableAgencyStep, ExecutionRuntime } from '@/server/lilka/tasks/domain/use-cases/types';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const logger = createPinoLoggerMock() as any;

const eventMapper = {
  stepStarted: (taskId: string, step: ExecutableAgencyStep, attempt: number) => ({ kind: 'step.started', taskId, stepId: step.id, attempt }),
  stepCompleted: (taskId: string, step: ExecutableAgencyStep, attempt: number) => ({ kind: 'step.completed', taskId, stepId: step.id, attempt }),
  stepFailed: (taskId: string, step: ExecutableAgencyStep, attempt: number, error: unknown) => ({
    kind: 'step.failed',
    taskId,
    stepId: step.id,
    attempt,
    error: error instanceof Error ? error.message : String(error),
  }),
  qualityGateResult: (taskId: string, step: ExecutableAgencyStep, result: { passed: boolean; feedback: string }, attempt: number) => ({
    kind: 'step.quality_gate.result',
    taskId,
    stepId: step.id,
    attempt,
    passed: result.passed,
    feedback: result.feedback,
  }),
} as any;

function createRuntime(persisted: any[] = []): ExecutionRuntime {
  return {
    task: { id: 'task-1', type: 'agency', agencyId: 'agency-1', status: 'running', input: 'initial input' } as any,
    usage: { tokensIn: 0, tokensOut: 0, costUsd: null },
    abortSignal: new AbortController().signal,
    abortTask: () => {},
    completedStepIds: new Set(),
    stepExecutions: [],
    attemptsByStep: new Map(),
    persist: async (input) => {
      persisted.push(structuredClone(input));
      return null;
    },
    agencyStack: ['agency-1'],
    invocationPath: [],
    messageService: {} as any,
  };
}

type MockStepOutput =
  | string
  | Error
  | {
      output: string;
      sendTasks?: Array<{
        instruction: string;
        targetStepId?: string | null;
        label?: string;
        observations?: string;
        artifacts?: string[];
        verification?: string;
      }>;
      blockedSendTaskReason?: string | null;
      subagencyExit?: { output: string; targetStepId?: string | null };
    };

function routeTo(targetStepId: string, output: string, label?: string): MockStepOutput {
  return { output, sendTasks: [{ instruction: output, targetStepId, ...(label ? { label } : {}) }] };
}

function renderOrientation(call: TaskStepMessageInput): string {
  const formatter = Object.create(GenerateTaskStepMessageUseCase.prototype);
  const current = call.lineTopologySteps?.find((step) => step.id === call.stepId);
  return formatter.formatAgencySystemContext({
    ...call,
    stepName: current?.name,
    stepDescription: current?.description,
    allowedNextStepIds: current?.allowedNextStepIds,
    agencyWorkflow: { name: 'Delivery', description: 'Deliver the verified output.', members: [] },
  });
}

function createService(
  outputs: Record<string, MockStepOutput[]>,
  events: any[] = [],
  agencies: Record<string, { id: string; name: string; entryStepId: string; steps: ExecutableAgencyStep[] }> = {},
): { service: TaskStepTraversalService; calls: any[] } {
  const calls: any[] = [];
  const messageService = {
    generateStepMessage: async (input: { stepId: string; input: string }) => {
      calls.push(input);
      const queue = outputs[input.stepId] ?? [];
      const next = queue.shift();
      if (next === undefined) throw new Error(`No mocked output for step ${input.stepId}`);
      if (next instanceof Error) throw next;
      const output = typeof next === 'string' ? next : next.output;
      const sendTasks = typeof next === 'string' ? undefined : next.sendTasks;
      const blockedSendTaskReason = typeof next === 'string' ? undefined : next.blockedSendTaskReason;
      const subagencyExit = typeof next === 'string' ? undefined : next.subagencyExit;
      return {
        messageId: `message-${input.stepId}-${calls.length}`,
        output,
        sendTasks,
        blockedSendTaskReason,
        subagencyExit,
        usage: { tokensIn: 1, tokensOut: 1, costUsd: 0.001 },
      };
    },
  };
  const abortRegistry = {
    isTimedOut: () => false,
    refreshTimeout: () => {},
  };
  const liveEvents = {
    publishTask: (task: any) => events.push({ kind: 'task.updated', task }),
    publish: (_taskId: string, event: any) => events.push(event),
  };
  const cancellationHandler = new TaskCancellationHandler(logger, abortRegistry as any);
  const publisher = new TaskProgressPublisher(liveEvents as any, eventMapper);
  const service = new TaskStepTraversalService(
    messageService as any,
    { queryAgencyById: async (id: string) => agencies[id] ?? null } as any,
    cancellationHandler,
    publisher,
    new StepPreparationService(),
    new StepStateManager(publisher, abortRegistry as any),
    new QualityGateEvaluator(),
    {
      ensureTerminalSteps: async () => {},
      resolveFinalStepId: (steps: ExecutableAgencyStep[]) => steps.find((step) => step.stepKind === 'final')?.id ?? null,
      resolveFailStepId: (steps: ExecutableAgencyStep[]) => steps.find((step) => step.stepKind === 'fail')?.id ?? null,
    } as any,
    logger,
  );
  return { service, calls };
}

const implementStep: ExecutableAgencyStep = {
  id: 'implement',
  name: 'Implement',
  order: 0,
  agent: { id: 'agent-implement', name: 'Implementer' },
  allowedNextStepIds: ['qa', 'route', 'check'],
} as any;

const qaStep: ExecutableAgencyStep = {
  id: 'qa',
  name: 'QA',
  order: 1,
  stepKind: 'quality_gate',
  agent: { id: 'agent-qa', name: 'QA' },
  maxRetries: 2,
  allowedNextStepIds: ['implement', 'finalize'],
} as any;

const finalizeStep: ExecutableAgencyStep = {
  id: 'finalize',
  name: 'Finalize',
  order: 2,
  agent: { id: 'agent-finalize', name: 'Finalizer' },
  allowedNextStepIds: ['final'],
} as any;

const terminalFinalStep: ExecutableAgencyStep = {
  id: 'final',
  name: 'Finalizado',
  order: 99,
  stepKind: 'final',
  allowedNextStepIds: [],
} as any;

const terminalFailStep: ExecutableAgencyStep = {
  id: 'fail',
  name: 'Falha',
  order: 100,
  stepKind: 'fail',
  allowedNextStepIds: [],
} as any;

const defaultSequenceSteps = [implementStep, qaStep, finalizeStep, terminalFinalStep, terminalFailStep];
const defaultSequenceOptions = { finalStepId: 'final', failStepId: 'fail', initialStepId: 'implement' };
const finalizeSequenceOptions = { ...defaultSequenceOptions, initialStepId: 'finalize' };

describe('TaskStepTraversalService', () => {
  it('requires send_task from the terminal-capable work step to reach Finalizado', async () => {
    const { service, calls } = createService({
      finalize: [routeTo('final', 'implementation validated', 'concluído')],
    });
    const runtime = createRuntime([]);

    const result = await service.executeStepSequence(runtime, [finalizeStep, terminalFinalStep, terminalFailStep], 'initial input', finalizeSequenceOptions);

    expect(result.taskOutcome).toMatchObject({
      label: 'concluído',
      output: 'implementation validated',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ terminalStep: true });
  });

  it('treats the last executable step with no configured exits as terminal-capable', async () => {
    const noExitStep = { ...finalizeStep, id: 'no-exit', allowedNextStepIds: [] };
    const { service, calls } = createService({
      'no-exit': [routeTo('final', 'done without a synthetic route', 'concluído')],
    });

    const result = await service.executeStepSequence(createRuntime(), [noExitStep, terminalFinalStep, terminalFailStep], 'input', {
      ...defaultSequenceOptions,
      initialStepId: 'no-exit',
    });

    expect(result.taskOutcome).toMatchObject({ label: 'concluído', output: 'done without a synthetic route' });
    expect(calls[0]).toMatchObject({ terminalStep: true });
  });

  it('completes the terminal work step on its first normal response', async () => {
    const events: any[] = [];
    const { service, calls } = createService(
      {
        finalize: [routeTo('final', 'work completed', 'concluído')],
      },
      events,
    );
    const runtime = createRuntime();

    const result = await service.executeStepSequence(runtime, [finalizeStep, terminalFinalStep, terminalFailStep], 'input', finalizeSequenceOptions);

    expect(result.taskOutcome).toMatchObject({ label: 'concluído', output: 'work completed' });
    expect(calls).toHaveLength(1);
    expect(runtime.attemptsByStep.get('finalize')).toBe(1);
    expect(runtime.stepExecutions.filter((record) => record.stepId === 'finalize')).toHaveLength(1);
    expect(runtime.stepExecutions[0]).toMatchObject({ attempt: 1, status: 'completed', output: 'work completed' });
    expect(events.filter((event) => event.kind === 'step.started' && event.stepId === 'finalize')).toHaveLength(1);
    expect(events.filter((event) => event.kind === 'step.completed' && event.stepId === 'finalize')).toHaveLength(1);
  });

  it('gives each self-loop visit its own protocol nudge and causal identities', async () => {
    const loopStep: ExecutableAgencyStep = {
      id: 'loop',
      name: 'Loop',
      order: 0,
      agent: { id: 'agent-loop', name: 'Looper' },
      allowedNextStepIds: ['loop', 'final'],
    } as any;
    const { service, calls } = createService({
      loop: ['first visit omitted the tool', routeTo('loop', 'visit again'), 'second visit omitted the tool', routeTo('final', 'done', 'concluído')],
    });
    const runtime = createRuntime();

    const result = await service.executeStepSequence(runtime, [loopStep, terminalFinalStep], 'input', { finalStepId: 'final', initialStepId: 'loop' });

    expect(result.output).toBe('[concluído] done');
    expect(calls).toHaveLength(4);
    expect(calls.map((call) => call.forceSendTaskHandoff ?? false)).toEqual([false, true, false, true]);
    expect(calls[0].attemptId).toBe(calls[1].attemptId);
    expect(calls[0].stepVisitId).toBe(calls[1].stepVisitId);
    expect(calls[2].attemptId).toBe(calls[3].attemptId);
    expect(calls[2].stepVisitId).toBe(calls[3].stepVisitId);
    expect(calls[2].attemptId).not.toBe(calls[0].attemptId);
    expect(calls[2].stepVisitId).not.toBe(calls[0].stepVisitId);
  });

  it('nudges a terminal work step that omits send_task and then accepts a valid terminal route', async () => {
    const events: any[] = [];
    const { service, calls } = createService(
      {
        finalize: ['initial output', routeTo('final', 'initial output', 'concluído')],
      },
      events,
    );
    const runtime = createRuntime();

    const result = await service.executeStepSequence(runtime, [finalizeStep, terminalFinalStep, terminalFailStep], 'input', finalizeSequenceOptions);

    expect(result.taskOutcome?.label).toBe('concluído');
    expect(calls).toHaveLength(2);
    expect(calls[1].forceSendTaskHandoff).toBe(true);
    expect(runtime.stepExecutions.find((record) => record.stepId === 'finalize')).toMatchObject({ attempt: 1, status: 'completed' });
    expect(runtime.completedStepIds.has('finalize')).toBe(true);
    expect(events.filter((event) => event.kind === 'step.completed' && event.stepId === 'finalize')).toHaveLength(1);
    expect(events.filter((event) => event.kind === 'step.failed' && event.stepId === 'finalize')).toHaveLength(0);
  });

  it('lets a terminal work step route to Finalizado with send_task and label', async () => {
    const { service } = createService({
      finalize: [routeTo('final', 'ignored model route', 'concluído')],
    });
    const runtime = createRuntime();
    runtime.task.collaborationProtocolVersion = 3;

    const result = await service.executeStepSequence(runtime, [finalizeStep, terminalFinalStep, terminalFailStep], 'input', finalizeSequenceOptions);
    expect(result.taskOutcome).toMatchObject({ label: 'concluído', output: 'ignored model route' });
  });

  it('marks a passing quality gate as approved and continues', async () => {
    const persisted: any[] = [];
    const events: any[] = [];
    const { service, calls } = createService(
      {
        implement: [routeTo('qa', 'implementation ready')],
        qa: ['{"passed":true,"feedback":"Approved by QA"}'],
        finalize: [routeTo('final', 'final output', 'concluído')],
      },
      events,
    );
    const runtime = createRuntime(persisted);

    const result = await service.executeStepSequence(runtime, defaultSequenceSteps, 'initial input', defaultSequenceOptions);

    expect(result.output).toBe('[concluído] final output');
    expect(result.bypasses).toHaveLength(0);
    expect(calls.map((call) => call.stepId)).toEqual(['implement', 'qa', 'finalize']);
    expect(runtime.stepExecutions.find((record) => record.stepId === 'qa')?.validation).toMatchObject({
      status: 'approved',
      feedback: 'Approved by QA',
    });
    expect(events).toContainEqual(expect.objectContaining({ kind: 'step.quality_gate.result', stepId: 'qa', passed: true, attempt: 1 }));
    expect(persisted.at(-1)?.stepId).toBe('final');
  });

  it('routes a failed quality gate back to the allowed previous step and passes on retry', async () => {
    const events: any[] = [];
    const { service, calls } = createService(
      {
        implement: [routeTo('qa', 'implementation v1'), routeTo('qa', 'implementation v2')],
        qa: ['{"passed":false,"feedback":"Missing acceptance criteria"}', '{"passed":true,"feedback":"Approved after retry"}'],
        finalize: [routeTo('final', 'final output after retry', 'concluído')],
      },
      events,
    );
    const runtime = createRuntime();

    const result = await service.executeStepSequence(runtime, [...defaultSequenceSteps].reverse(), 'initial input', defaultSequenceOptions);

    expect(result.output).toBe('[concluído] final output after retry');
    expect(result.bypasses).toHaveLength(0);
    expect(calls.map((call) => call.stepId)).toEqual(['implement', 'qa', 'implement', 'qa', 'finalize']);
    expect(calls[2].input).toContain('Missing acceptance criteria');
    expect(runtime.stepExecutions.find((record) => record.stepId === 'qa' && record.attempt === 1)?.validation).toMatchObject({
      status: 'changes_requested',
      feedback: 'Missing acceptance criteria',
    });
    expect(runtime.stepExecutions.find((record) => record.stepId === 'qa' && record.attempt === 2)?.validation).toMatchObject({
      status: 'approved',
      feedback: 'Approved after retry',
    });
    expect(events).toContainEqual(expect.objectContaining({ kind: 'step.quality_gate.result', stepId: 'qa', passed: false, attempt: 1 }));
    expect(events).toContainEqual(expect.objectContaining({ kind: 'step.quality_gate.result', stepId: 'qa', passed: true, attempt: 2 }));
  });

  it('fails closed by default when a quality gate exhausts retries without passing', async () => {
    const qaNoRetry = { ...qaStep, maxRetries: 0 };
    const { service, calls } = createService({
      implement: [routeTo('qa', 'implementation v1')],
      qa: ['{"passed":false,"feedback":"Still failing"}'],
    });
    const runtime = createRuntime([]);

    const result = await service.executeStepSequence(
      runtime,
      [implementStep, qaNoRetry, finalizeStep, terminalFinalStep, terminalFailStep],
      'initial input',
      defaultSequenceOptions,
    );

    expect(result.bypasses).toHaveLength(0);
    expect(result.taskOutcome?.label).toBe('falha');
    expect(result.taskOutcome?.output).toContain('Still failing');
    expect(result.output).toContain('[falha]');
    expect(calls.map((call) => call.stepId)).toEqual(['implement', 'qa']);
    expect(renderOrientation(calls[1])).toContain('retry limit: 0; exhausted -> Failed');
    expect(renderOrientation(calls[1])).not.toContain('changes_required (retry)');
    expect(runtime.stepExecutions.find((record) => record.stepId === 'qa')?.validation).toMatchObject({
      status: 'changes_requested',
      feedback: 'Still failing',
    });

    // Without a failStepId, default fail-closed throws explicitly instead of completing.
    const noFail = createService({
      implement: [routeTo('qa', 'implementation v1')],
      qa: ['{"passed":false,"feedback":"Blocking defect"}'],
    });
    await expect(
      noFail.service.executeStepSequence(createRuntime([]), [implementStep, qaNoRetry, finalizeStep, terminalFinalStep], 'initial input', {
        finalStepId: 'final',
        failStepId: null,
        initialStepId: 'implement',
      }),
    ).rejects.toThrow(/Blocking defect/);
  });

  it('continues with a bypass payload when onMaxRetriesExceeded is explicitly set to bypass', async () => {
    const qaAdvisoryBypass = { ...qaStep, maxRetries: 0, stationConfig: { onMaxRetriesExceeded: 'bypass' as const } };
    const persisted: any[] = [];
    const { service, calls } = createService({
      implement: [routeTo('qa', 'implementation v1')],
      qa: ['{"passed":false,"feedback":"Still failing"}'],
      finalize: [routeTo('final', 'final output with bypass', 'concluído')],
    });
    const runtime = createRuntime(persisted);

    const result = await service.executeStepSequence(
      runtime,
      [implementStep, qaAdvisoryBypass, finalizeStep, terminalFinalStep, terminalFailStep],
      'initial input',
      defaultSequenceOptions,
    );

    expect(result.output).toBe('[concluído] final output with bypass');
    expect(result.bypasses).toEqual([{ stepName: 'QA', attempt: 1, maxRetries: 1, feedback: 'Still failing' }]);
    expect((runtime.task.context as any)?.qualityGateBypasses).toEqual([{ stepName: 'QA', attempt: 1, maxRetries: 1, feedback: 'Still failing' }]);
    expect(persisted.some((entry) => Array.isArray(entry.context?.qualityGateBypasses))).toBe(true);
    expect(result.taskOutcome?.terminalOutcome).toMatchObject({
      validation: 'quality_gate_bypassed',
      failureCode: 'QUALITY_GATE_BYPASSED',
    });
    expect(calls.map((call) => call.stepId)).toEqual(['implement', 'qa', 'finalize']);
    expect(renderOrientation(calls[1])).toContain('retry limit: 0; exhausted -> bypass to approved route');
    expect(calls[2].input).toContain('liberada por bypass');
    expect(calls[2].input).toContain('Still failing');
    expect(runtime.stepExecutions.find((record) => record.stepId === 'qa')?.validation).toMatchObject({
      status: 'changes_requested',
      feedback: 'Still failing',
    });
  });

  it('frames rework continuation neutrally with <current_work_state> and <next_action_items> from prior observations and artifacts', async () => {
    const { service, calls } = createService({
      implement: [
        {
          output: 'implementation v1',
          sendTasks: [
            {
              instruction: 'Check the implementation',
              targetStepId: 'QA',
              observations: 'Created parser and unit suite.',
              artifacts: ['src/parser.ts', 'test/parser.test.ts'],
              verification: 'bun test: 4/4 passed',
            },
          ],
        },
        routeTo('QA', 'implementation v2'),
      ],
      qa: ['{"status":"changes_required","feedback":"Add empty-array boundary guard."}', '{"status":"approved","feedback":"All checks pass."}'],
      finalize: [routeTo('final', 'shipped', 'concluído')],
    });
    const runtime = createRuntime();

    const result = await service.executeStepSequence(runtime, defaultSequenceSteps, 'initial input', defaultSequenceOptions);

    expect(result.taskOutcome).toEqual({ label: 'concluído', output: 'shipped' });
    // Downstream QA received structured <previous_station_handoff> and station name routing resolved to 'qa'
    expect(calls[1].stepId).toBe('qa');
    expect(calls[1].input).toContain('<previous_station_handoff>');
    expect(calls[1].input).toContain('From: Implement');
    expect(calls[1].input).toContain('Created parser and unit suite.');
    expect(calls[1].input).toContain('- src/parser.ts');
    expect(calls[1].input).toContain('bun test: 4/4 passed');
    expect(runtime.stepExecutions.find((record) => record.stepId === 'implement' && record.attempt === 1)).toMatchObject({
      observations: 'Created parser and unit suite.',
      artifacts: ['src/parser.ts', 'test/parser.test.ts'],
      verification: 'bun test: 4/4 passed',
    });

    // Rework continuation to Implement is neutral English with no rejection/quality gate framing
    const reworkInput = calls[2].input as string;
    expect(reworkInput).toContain('<current_work_state>');
    expect(reworkInput).toContain('Created parser and unit suite.');
    expect(reworkInput).toContain('- src/parser.ts');
    expect(reworkInput).toContain('<next_action_items>');
    expect(reworkInput).toContain('Add empty-array boundary guard.');
    expect(reworkInput.toLowerCase()).not.toContain('quality gate');
    expect(reworkInput.toLowerCase()).not.toContain('rejected');
    expect(reworkInput.toLowerCase()).not.toContain('reprovado');
    expect(reworkInput.toLowerCase()).not.toContain('reprovou');

    // Orientation metadata is forwarded to generateStepMessage
    expect(calls[0]).toMatchObject({ stepKind: 'normal', stepAttempt: 1, entryStepId: 'implement' });
    expect(calls[1]).toMatchObject({ stepKind: 'quality_gate', stepAttempt: 1, stepMaxAttempts: 3 });
  });

  it('executes stationConfig.preCheck and attaches conditional <workspace_evidence> only on downstream dirty Git stations', async () => {
    const { mkdtemp, rm, writeFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { ExecHelper } = await import('@/server/shared/helpers/exec.helper');
    const dir = await mkdtemp(join(tmpdir(), 'lilka-traversal-evidence-'));
    try {
      await ExecHelper.execFile('git', ['init'], { cwd: dir });
      await ExecHelper.execFile('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
      await ExecHelper.execFile('git', ['config', 'user.name', 'Test User'], { cwd: dir });
      await writeFile(join(dir, 'mod.ts'), 'export const n = 1;\n', 'utf8');
      await ExecHelper.execFile('git', ['add', '.'], { cwd: dir });
      await ExecHelper.execFile('git', ['commit', '-m', 'init'], { cwd: dir });
      await writeFile(join(dir, 'mod.ts'), 'export const n = 2;\n', 'utf8');

      const qaWithPreCheck: ExecutableAgencyStep = {
        ...qaStep,
        stationConfig: { preCheck: { command: 'echo precheck-passed-sentinel' } },
      };
      const { service, calls } = createService({
        implement: [routeTo('qa', 'ready for verification')],
        qa: ['{"status":"approved","feedback":"Precheck and diff look good."}'],
        finalize: [routeTo('final', 'done', 'concluído')],
      });
      const runtime = createRuntime();
      runtime.task.context = { currentPath: dir };

      await service.executeStepSequence(
        runtime,
        [implementStep, qaWithPreCheck, finalizeStep, terminalFinalStep, terminalFailStep],
        'start',
        defaultSequenceOptions,
      );

      // Entry station does not receive <workspace_evidence>
      expect(calls[0].input).not.toContain('<workspace_evidence>');
      // Downstream QA receives both <workspace_evidence> and <station_precheck_evidence>
      expect(calls[1].input).toContain('<workspace_evidence>');
      expect(calls[1].input).toContain('M mod.ts');
      expect(calls[1].input).toContain('<station_precheck_evidence>');
      expect(calls[1].input).toContain('precheck-passed-sentinel');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('marks the station running and publishes step.started BEFORE awaiting stationConfig.preCheck', async () => {
    const events: any[] = [];
    const qaWithToolPreCheck: ExecutableAgencyStep = {
      ...qaStep,
      stationConfig: { preCheck: { toolName: 'slow_check', args: {} } },
    };
    const { service } = createService(
      {
        implement: [routeTo('qa', 'ready')],
        qa: ['{"status":"approved","feedback":"ok"}'],
        finalize: [routeTo('final', 'done', 'concluído')],
      },
      events,
    );
    const runtime = createRuntime();
    let qaRunningWhenPreCheckRan = false;
    let qaStepStartedBeforePreCheck = false;
    runtime.runPreCheckTool = async () => {
      qaRunningWhenPreCheckRan = runtime.stepExecutions.some((r) => r.stepId === 'qa' && r.status === 'running');
      qaStepStartedBeforePreCheck = events.some((e) => e.kind === 'step.started' && e.stepId === 'qa');
      return { ok: true };
    };

    await service.executeStepSequence(
      runtime,
      [implementStep, qaWithToolPreCheck, finalizeStep, terminalFinalStep, terminalFailStep],
      'start',
      defaultSequenceOptions,
    );

    expect(qaRunningWhenPreCheckRan).toBe(true);
    expect(qaStepStartedBeforePreCheck).toBe(true);
  });

  it('aligns local maxRetries semantics with cloud traversal (maxRetries=1 grants 1 retry / 2 total attempts)', async () => {
    const qaOneRetry = { ...qaStep, maxRetries: 1 };
    const { service, calls } = createService({
      implement: [routeTo('qa', 'v1'), routeTo('qa', 'v2')],
      qa: ['{"passed":false,"feedback":"Fix issue 1"}', '{"passed":true,"feedback":"Approved on retry"}'],
      finalize: [routeTo('final', 'clean pass', 'concluído')],
    });
    const runtime = createRuntime();

    const result = await service.executeStepSequence(
      runtime,
      [implementStep, qaOneRetry, finalizeStep, terminalFinalStep, terminalFailStep],
      'initial input',
      defaultSequenceOptions,
    );

    expect(result.bypasses).toHaveLength(0);
    expect(calls.map((call) => call.stepId)).toEqual(['implement', 'qa', 'implement', 'qa', 'finalize']);
    expect(result.taskOutcome).toEqual({ label: 'concluído', output: 'clean pass' });
  });

  it('scales MaxVisitsPerStep dynamically above 5 when a quality_gate configures high maxRetries', async () => {
    const qaManyRetries = { ...qaStep, maxRetries: 10 };
    const implOutputs = Array.from({ length: 7 }, (_, i) => routeTo('qa', `v${i + 1}`));
    const qaOutputs = [
      ...Array.from({ length: 6 }, (_, i) => `{"passed":false,"feedback":"Rework round ${i + 1}"}`),
      '{"passed":true,"feedback":"Passed on round 7"}',
    ];
    const { service, calls } = createService({
      implement: implOutputs,
      qa: qaOutputs,
      finalize: [routeTo('final', 'approved after 6 reworks', 'concluído')],
    });
    const runtime = createRuntime();

    const result = await service.executeStepSequence(
      runtime,
      [implementStep, qaManyRetries, finalizeStep, terminalFinalStep, terminalFailStep],
      'initial input',
      defaultSequenceOptions,
    );

    expect(result.bypasses).toHaveLength(0);
    expect(result.taskOutcome).toEqual({ label: 'concluído', output: 'approved after 6 reworks' });
    expect(calls.filter((call) => call.stepId === 'qa')).toHaveLength(7);
  });

  it('routes send_task back through the same task instead of creating child tasks', async () => {
    const routeStep: ExecutableAgencyStep = {
      id: 'route',
      name: 'Route',
      order: 1,
      agent: { id: 'agent-route', name: 'Router' },
      allowedNextStepIds: ['implement', 'finalize'],
    } as any;
    const events: any[] = [];
    const { service, calls } = createService(
      {
        implement: [routeTo('route', 'implementation v1'), routeTo('route', 'implementation v2')],
        route: [
          {
            output: 'needs work',
            sendTasks: [{ instruction: 'Revise with more detail', targetStepId: 'implement' }],
          },
          routeTo('finalize', 'approved'),
        ],
        finalize: [routeTo('final', 'final output', 'concluído')],
      },
      events,
    );
    const runtime = createRuntime();

    const result = await service.executeStepSequence(
      runtime,
      [implementStep, routeStep, finalizeStep, terminalFinalStep, terminalFailStep],
      'initial input',
      defaultSequenceOptions,
    );

    expect(result.output).toBe('[concluído] final output');
    expect(result.routedToChildTasks).toBe(true);
    expect(calls.map((call) => call.stepId)).toEqual(['implement', 'route', 'implement', 'route', 'finalize']);
    expect(calls[2].input).toContain('<previous_station_handoff>');
    expect(calls[2].input).toContain('From: Route');
    expect(calls[2].input).toContain('Revise with more detail');
    expect(runtime.stepExecutions.filter((record) => record.stepId === 'implement')).toHaveLength(2);
    expect(events.some((event) => event.kind === 'task.updated' && event.task?.dependsOnTaskId === runtime.task.id)).toBe(false);
  });

  it('does not treat a generic Check step as a quality gate without stepKind quality_gate', async () => {
    const checkStep: ExecutableAgencyStep = {
      id: 'check',
      name: 'Check',
      order: 1,
      stepKind: 'normal',
      agent: { id: 'agent-check', name: 'Checker' },
      allowedNextStepIds: ['implement', 'finalize'],
    } as any;
    const { service, calls } = createService({
      implement: [routeTo('check', 'implementation v1')],
      check: [routeTo('finalize', 'ordinary check output without approval language')],
      finalize: [routeTo('final', 'final output', 'concluído')],
    });
    const runtime = createRuntime();

    const result = await service.executeStepSequence(
      runtime,
      [implementStep, checkStep, finalizeStep, terminalFinalStep, terminalFailStep],
      'initial input',
      defaultSequenceOptions,
    );

    expect(result.output).toBe('[concluído] final output');
    expect(result.bypasses).toHaveLength(0);
    expect(calls.map((call) => call.stepId)).toEqual(['implement', 'check', 'finalize']);
    expect(runtime.stepExecutions.find((record) => record.stepId === 'check')?.validation).toMatchObject({ status: 'pending' });
  });

  it('completes through the mandatory final step when send_task includes a valid label', async () => {
    const finalStep: ExecutableAgencyStep = {
      id: 'final',
      name: 'Finalizado',
      order: 99,
      stepKind: 'final',
      allowedNextStepIds: [],
    } as any;
    const routeStep: ExecutableAgencyStep = {
      id: 'route',
      name: 'Route',
      order: 1,
      agent: { id: 'agent-route', name: 'Router' },
      allowedNextStepIds: [],
    } as any;
    const { service } = createService({
      implement: [routeTo('route', 'done work')],
      route: [
        {
          output: 'ready to finish',
          sendTasks: [{ instruction: 'Task approved', targetStepId: 'final', label: 'concluído' }],
        },
      ],
    });
    const runtime = createRuntime();

    const result = await service.executeStepSequence(runtime, [implementStep, routeStep, finalStep], 'initial input', {
      finalStepId: 'final',
      initialStepId: 'implement',
    });

    expect(result.taskOutcome).toEqual({ label: 'concluído', output: 'Task approved' });
    expect(result.output).toBe('[concluído] Task approved');
  });

  it('returns a completed sub-agency to its parent-owned continuation instead of finishing the root task', async () => {
    const innerWork = {
      id: 'inner-work',
      agencyId: 'child-agency',
      name: 'Inner work',
      agent: { id: 'inner-agent', name: 'Inner agent' },
      allowedNextStepIds: ['inner-final'],
    } as ExecutableAgencyStep;
    const innerFinal = { id: 'inner-final', agencyId: 'child-agency', name: 'Finalizado', stepKind: 'final', allowedNextStepIds: [] } as ExecutableAgencyStep;
    const delegate = {
      id: 'delegate',
      agencyId: 'agency-1',
      name: 'Delegate',
      subAgency: { id: 'child-agency', name: 'Child' },
      allowedNextStepIds: ['close'],
    } as ExecutableAgencyStep;
    const close = {
      id: 'close',
      agencyId: 'agency-1',
      name: 'Close',
      agent: { id: 'closer', name: 'Closer' },
      allowedNextStepIds: [],
    } as ExecutableAgencyStep;
    const { service, calls } = createService(
      {
        'inner-work': [{ output: 'child result', subagencyExit: { output: 'child result' } }],
        close: [routeTo('final', 'root complete', 'concluído')],
      },
      [],
      { 'child-agency': { id: 'child-agency', name: 'Child', entryStepId: 'inner-work', steps: [innerWork, innerFinal] } },
    );
    const runtime = createRuntime();

    const result = await service.executeStepSequence(runtime, [delegate, close, terminalFinalStep], 'start', {
      initialStepId: 'delegate',
      finalStepId: 'final',
      failStepId: 'fail',
    });

    expect(result.taskOutcome?.output).toBe('root complete');
    expect(calls.map((call) => [call.stepId, call.completionMode])).toEqual([
      ['inner-work', 'subagency_terminal'],
      ['close', 'task_terminal'],
    ]);
    expect(renderOrientation(calls[0])).toContain('Inner work [YOU ARE HERE] -> Completed');
    expect(renderOrientation(calls[0])).not.toContain('Delegate -> Close');
    expect(renderOrientation(calls[1])).toContain('Delegate (sub-Line: Child)');
    expect(renderOrientation(calls[1])).not.toContain('Inner work');
    expect(runtime.stepExecutions.find((record) => record.stepId === 'delegate')?.status).toBe('completed');
    expect(runtime.stepExecutions.find((record) => record.stepId === 'inner-work')?.invocationPath?.[0]).toMatchObject({ wrapperStepId: 'delegate' });
  });

  it('returns a sub-agency to its parent when the terminal step routes via send_task to Finalizado', async () => {
    const innerWork = {
      id: 'inner-work',
      agencyId: 'child-agency',
      name: 'Inner work',
      agent: { id: 'inner-agent', name: 'Inner agent' },
      allowedNextStepIds: ['inner-final', 'inner-fail'],
    } as ExecutableAgencyStep;
    const innerFinal = { id: 'inner-final', agencyId: 'child-agency', name: 'Finalizado', stepKind: 'final', allowedNextStepIds: [] } as ExecutableAgencyStep;
    const innerFail = { id: 'inner-fail', agencyId: 'child-agency', name: 'Falha', stepKind: 'fail', allowedNextStepIds: [] } as ExecutableAgencyStep;
    const delegate = {
      id: 'delegate',
      agencyId: 'agency-1',
      name: 'Delegate',
      subAgency: { id: 'child-agency', name: 'Child' },
      allowedNextStepIds: ['close'],
    } as ExecutableAgencyStep;
    const close = {
      id: 'close',
      agencyId: 'agency-1',
      name: 'Close',
      agent: { id: 'closer', name: 'Closer' },
      allowedNextStepIds: ['final'],
    } as ExecutableAgencyStep;
    const { service } = createService(
      {
        'inner-work': [routeTo('inner-final', 'child result via send_task', 'concluído')],
        close: [routeTo('final', 'root complete', 'concluído')],
      },
      [],
      { 'child-agency': { id: 'child-agency', name: 'Child', entryStepId: 'inner-work', steps: [innerWork, innerFinal, innerFail] } },
    );

    const result = await service.executeStepSequence(createRuntime(), [delegate, close, terminalFinalStep], 'start', {
      initialStepId: 'delegate',
      finalStepId: 'final',
      failStepId: 'fail',
    });

    expect(result.taskOutcome?.output).toBe('root complete');
    expect(result.taskOutcome?.label).toBe('concluído');
  });

  it('returns a sub-agency to its parent when the terminal step emits invalid send_task routes', async () => {
    const innerWork = {
      id: 'inner-work',
      agencyId: 'child-agency',
      name: 'Inner work',
      agent: { id: 'inner-agent', name: 'Inner agent' },
      allowedNextStepIds: ['inner-final', 'inner-fail'],
    } as ExecutableAgencyStep;
    const innerFinal = { id: 'inner-final', agencyId: 'child-agency', name: 'Finalizado', stepKind: 'final', allowedNextStepIds: [] } as ExecutableAgencyStep;
    const innerFail = { id: 'inner-fail', agencyId: 'child-agency', name: 'Falha', stepKind: 'fail', allowedNextStepIds: [] } as ExecutableAgencyStep;
    const delegate = {
      id: 'delegate',
      agencyId: 'agency-1',
      name: 'Delegate',
      subAgency: { id: 'child-agency', name: 'Child' },
      allowedNextStepIds: ['close'],
    } as ExecutableAgencyStep;
    const close = {
      id: 'close',
      agencyId: 'agency-1',
      name: 'Close',
      agent: { id: 'closer', name: 'Closer' },
      allowedNextStepIds: ['final'],
    } as ExecutableAgencyStep;
    const { service } = createService(
      {
        'inner-work': [{ output: 'child result without valid route', sendTasks: [{ instruction: 'bad route', targetStepId: 'outside-parent-step' }] }],
        close: [routeTo('final', 'root complete', 'concluído')],
      },
      [],
      { 'child-agency': { id: 'child-agency', name: 'Child', entryStepId: 'inner-work', steps: [innerWork, innerFinal, innerFail] } },
    );
    const runtime = createRuntime();

    const result = await service.executeStepSequence(runtime, [delegate, close, terminalFinalStep], 'start', {
      initialStepId: 'delegate',
      finalStepId: 'final',
      failStepId: 'fail',
    });

    expect(result.taskOutcome?.output).toBe('root complete');
    expect(runtime.stepExecutions.find((record) => record.stepId === 'inner-work')?.status).toBe('completed');
    expect(runtime.stepExecutions.find((record) => record.stepId === 'delegate')?.status).toBe('completed');
  });

  it('persists the task row before publishing step-start and step-done (closes the concurrent-refetch race)', async () => {
    const events: any[] = [];
    const { service } = createService({ finalize: [routeTo('final', 'work completed', 'concluído')] }, events);
    const runtime = createRuntime();
    const originalPersist = runtime.persist;
    runtime.persist = async (input) => {
      events.push({ kind: '__persist__', stepId: (input as { stepId?: string }).stepId });
      return originalPersist(input);
    };

    await service.executeStepSequence(runtime, [finalizeStep, terminalFinalStep, terminalFailStep], 'input', finalizeSequenceOptions);

    expect(events.filter((event) => event.stepId === 'finalize').map((event) => event.kind)).toEqual([
      '__persist__',
      'step.started',
      '__persist__',
      'step.completed',
    ]);
  });

  it('describes both alternatives without requiring a valid verdict route from an unvisited gate', async () => {
    const choose = { ...implementStep, name: 'Choose', allowedNextStepIds: ['qa', 'finalize'] };
    const ambiguousGate = { ...qaStep, allowedNextStepIds: ['finalize', 'final'] };
    const { service, calls } = createService({
      implement: [routeTo('finalize', 'Ready to close')],
      finalize: [routeTo('final', 'Closed', 'concluído')],
    });
    const steps = [ambiguousGate, finalizeStep, choose, terminalFinalStep, terminalFailStep];
    const result = await service.executeStepSequence(createRuntime(), steps, 'input', defaultSequenceOptions);
    expect(result.taskOutcome?.output).toBe('Closed');
    expect(calls.map((call) => call.stepId)).toEqual(['implement', 'finalize']);
    const context = renderOrientation(calls[0]);
    expect(context).toContain('Topology: configured routes (entry: Choose)');
    expect(context).toContain('Choose [YOU ARE HERE] -> alternatives: QA | Finalize');
    expect(context).toContain('QA (quality gate) — configured: Finalize | Completed');
    expect(context).not.toContain('QA (quality gate) — approved');
  });

  it('joins parallel branches once in persisted child order and hands off one combined payload', async () => {
    const parallel: ExecutableAgencyStep = {
      id: 'parallel',
      name: 'Reviewers',
      order: 0,
      allowedNextStepIds: ['finalize'],
      parallelChildren: [
        { id: 'z-child', name: 'First', order: 0, agent: { id: 'agent-first', name: 'First' }, allowedNextStepIds: [] } as any,
        { id: 'a-child', name: 'Second', order: 1, agent: { id: 'agent-second', name: 'Second' }, allowedNextStepIds: [] } as any,
      ],
    } as any;
    const { service, calls } = createService({
      'z-child': ['first output'],
      'a-child': ['second output'],
      finalize: [routeTo('final', 'joined', 'concluído')],
    });

    const result = await service.executeStepSequence(createRuntime(), [parallel, finalizeStep, terminalFinalStep, terminalFailStep], 'input', {
      finalStepId: 'final',
      failStepId: 'fail',
      initialStepId: 'parallel',
    });

    expect(result.taskOutcome?.output).toBe('joined');
    expect(renderOrientation(calls.find((call) => call.stepId === 'z-child'))).toContain('First [YOU ARE HERE] + Second; join at Reviewers -> Finalize');
    expect(calls.filter((call) => call.stepId === 'finalize')).toHaveLength(1);
    expect(calls.find((call) => call.stepId === 'finalize')?.input).toBe(
      'Resultados paralelos de Reviewers:\n\n[First]\nfirst output\n\n[Second]\nsecond output',
    );
  });

  it('carries the prepared parent and siblings through branch generation, then sends the merged result to one gate and preserves its nudge context', async () => {
    const sharedAgent = { id: 'agent-1', name: 'Reviewer', systemPrompt: 'PRIVATE AGENT PROMPT' };
    const prepared = new StepPreparationService().prepareExecutableSteps([
      { id: 'checks', name: 'Checks', allowedNextStepIds: ['gate'] },
      { id: 'audio', name: 'Audio', parentId: 'checks', agent: sharedAgent, description: 'Measure levels.', allowedNextStepIds: [] },
      { id: 'captions', name: 'Captions', parentId: 'checks', agent: sharedAgent, description: 'Verify timing.', allowedNextStepIds: [] },
      { id: 'unused', name: 'No agent', parentId: 'checks', allowedNextStepIds: [] },
      { ...qaStep, id: 'gate', name: 'Approval', returnStepId: 'checks', allowedNextStepIds: ['final'] },
      terminalFinalStep,
      terminalFailStep,
    ]);
    const walkthrough = 'Checked export-v2.mp4: measured audio levels and verified subtitle timing against the brief. Both checks passed.';
    const { service, calls } = createService({
      audio: ['Levels OK'],
      captions: ['Timing OK'],
      gate: ['{"status":"approved","feedback":"Both OK"}', JSON.stringify({ status: 'approved', feedback: 'Both OK', walkthrough })],
    });
    const runtime = createRuntime();
    runtime.task.collaborationProtocolVersion = 3;
    const result = await service.executeStepSequence(
      runtime,
      prepared.filter((step) => !step.parentId),
      'Check export-v2.mp4',
      {
        ...defaultSequenceOptions,
        initialStepId: 'checks',
      },
    );
    expect(result.taskOutcome?.label).toBe('concluído');
    const audio = calls.find((call) => call.stepId === 'audio');
    const captions = calls.find((call) => call.stepId === 'captions');
    expect(audio.completionMode).toBe('parallel_branch');
    expect(audio.input).toBe('Check export-v2.mp4');
    expect(JSON.stringify(audio.lineTopologySteps)).not.toContain('PRIVATE AGENT PROMPT');
    const context = renderOrientation(audio);
    expect(context).toContain('Checks (parallel parent) — branches: Audio [YOU ARE HERE] + Captions; join at Checks -> Approval');
    expect(context).toContain('Audio (agent: Reviewer) [YOU ARE HERE] — Measure levels.');
    expect(context).toContain('Captions (agent: Reviewer) — Verify timing.');
    expect(context).toContain('Responsibility: Measure levels.');
    expect(context).toContain('parallel parent Checks');
    expect(context).toContain('Parallel siblings: Captions.');
    expect(context).not.toContain('Allowed next stations:');
    expect(context).not.toContain('No agent');
    expect(context.split('</line_context>')[0]).not.toContain('send_task');
    expect(renderOrientation(captions)).toContain('Audio + Captions [YOU ARE HERE]');
    const gates = calls.filter((call) => call.stepId === 'gate');
    expect(gates).toHaveLength(2);
    expect(gates[0].input).toContain('[Audio]\nLevels OK');
    expect(gates[0].input).toContain('[Captions]\nTiming OK');
    for (const gate of gates) {
      const gateContext = renderOrientation(gate);
      expect(gateContext).toContain('Approval [YOU ARE HERE] (quality gate) — approved -> Completed; changes_required (retry) -> Checks');
      expect(gateContext).toContain('Current station: Approval (kind: quality_gate, attempt: 1/3)');
      expect(gateContext).not.toContain('Allowed next stations:');
    }
  });

  it('sets completionMode to quality_gate for quality_gate stations', async () => {
    const { service, calls } = createService({
      implement: [routeTo('qa', 'implementation ready')],
      qa: ['{"status":"approved","feedback":"All checks pass"}'],
      finalize: [routeTo('final', 'done', 'concluído')],
    });

    await service.executeStepSequence(createRuntime(), defaultSequenceSteps, 'initial input', defaultSequenceOptions);

    expect(calls.find((call) => call.stepId === 'qa')).toMatchObject({
      completionMode: 'quality_gate',
      terminalStep: false,
    });
  });

  it('runs two chained quality_gate stations with explicit returnStepId through rework loops to Completed', async () => {
    const impl: ExecutableAgencyStep = {
      id: 'impl',
      name: 'Implementer',
      stepKind: 'normal',
      agent: { id: 'agent-impl', name: 'Implementer' },
      allowedNextStepIds: ['gate-a'],
    } as any;
    const gateA: ExecutableAgencyStep = {
      id: 'gate-a',
      name: 'CorrectnessGate',
      stepKind: 'quality_gate',
      agent: { id: 'agent-gate-a', name: 'CorrectnessReviewer' },
      returnStepId: 'impl',
      maxRetries: 3,
      allowedNextStepIds: ['impl', 'gate-b'],
    } as any;
    const gateB: ExecutableAgencyStep = {
      id: 'gate-b',
      name: 'ContractsGate',
      stepKind: 'quality_gate',
      agent: { id: 'agent-gate-b', name: 'ContractsReviewer' },
      returnStepId: 'impl',
      maxRetries: 3,
      allowedNextStepIds: ['impl', 'final'],
    } as any;
    const completed: ExecutableAgencyStep = {
      id: 'final',
      name: 'Completed',
      stepKind: 'final',
      allowedNextStepIds: [],
    } as any;

    const { service, calls } = createService({
      impl: [routeTo('gate-a', 'impl v1'), routeTo('gate-a', 'impl v2'), routeTo('gate-a', 'impl v3')],
      'gate-a': [
        '{"status":"changes_required","feedback":"GateA: fix edge case"}',
        '{"status":"approved","feedback":"GateA: ok"}',
        '{"status":"approved","feedback":"GateA: ok after GateB fix"}',
      ],
      'gate-b': ['{"status":"changes_required","feedback":"GateB: tighten type contract"}', '{"status":"approved","feedback":"GateB: contracts verified"}'],
    });

    const result = await service.executeStepSequence(createRuntime(), [impl, gateA, gateB, completed, terminalFailStep], 'build feature', {
      finalStepId: 'final',
      failStepId: 'fail',
      initialStepId: 'impl',
    });

    expect(result.bypasses).toHaveLength(0);
    expect(result.taskOutcome?.label).toBe('concluído');
    expect(calls.map((call) => call.stepId)).toEqual(['impl', 'gate-a', 'impl', 'gate-a', 'gate-b', 'impl', 'gate-a', 'gate-b']);
    expect(calls[2].input).toContain('GateA: fix edge case');
    expect(calls[5].input).toContain('GateB: tighten type contract');
    expect(calls.filter((call) => call.stepId === 'gate-a' || call.stepId === 'gate-b').every((call) => call.completionMode === 'quality_gate')).toBe(true);
  });

  it('runs two chained quality_gate stations using legacy allowedNextStepIds only (without returnStepId) even in reversed array order', async () => {
    const impl: ExecutableAgencyStep = {
      id: 'impl',
      name: 'Implementer',
      stepKind: 'normal',
      agent: { id: 'agent-impl', name: 'Implementer' },
      allowedNextStepIds: ['gate-a'],
    } as any;
    const gateA: ExecutableAgencyStep = {
      id: 'gate-a',
      name: 'CorrectnessGate',
      stepKind: 'quality_gate',
      agent: { id: 'agent-gate-a', name: 'CorrectnessReviewer' },
      maxRetries: 3,
      allowedNextStepIds: ['impl', 'gate-b'],
    } as any;
    const gateB: ExecutableAgencyStep = {
      id: 'gate-b',
      name: 'ContractsGate',
      stepKind: 'quality_gate',
      agent: { id: 'agent-gate-b', name: 'ContractsReviewer' },
      maxRetries: 3,
      allowedNextStepIds: ['impl', 'final'],
    } as any;
    const completed: ExecutableAgencyStep = {
      id: 'final',
      name: 'Completed',
      stepKind: 'final',
      allowedNextStepIds: [],
    } as any;

    const { service, calls } = createService({
      impl: [routeTo('gate-a', 'impl v1'), routeTo('gate-a', 'impl v2'), routeTo('gate-a', 'impl v3')],
      'gate-a': [
        '{"status":"changes_required","feedback":"GateA: missing test"}',
        '{"status":"approved","feedback":"GateA: tests ok"}',
        '{"status":"approved","feedback":"GateA: still ok"}',
      ],
      'gate-b': ['{"status":"changes_required","feedback":"GateB: remove any cast"}', '{"status":"approved","feedback":"GateB: clean types"}'],
    });

    const result = await service.executeStepSequence(createRuntime(), [terminalFailStep, completed, gateB, gateA, impl], 'build feature', {
      finalStepId: 'final',
      failStepId: 'fail',
      initialStepId: 'impl',
    });

    expect(result.bypasses).toHaveLength(0);
    expect(result.taskOutcome?.label).toBe('concluído');
    expect(calls.map((call) => call.stepId)).toEqual(['impl', 'gate-a', 'impl', 'gate-a', 'gate-b', 'impl', 'gate-a', 'gate-b']);
    expect(renderOrientation(calls[3])).toContain(
      'CorrectnessGate [YOU ARE HERE] (quality gate) — approved -> ContractsGate; changes_required (retry) -> Implementer',
    );
    expect(renderOrientation(calls[3])).toContain('ContractsGate (quality gate) — approved -> Completed; changes_required (retry) -> Implementer');
  });

  it('allows a normal reviewer with [implement, final] to loop back or finish at Completed using EN aliases under protocol v3', async () => {
    const reviewer: ExecutableAgencyStep = {
      id: 'reviewer',
      name: 'Reviewer',
      stepKind: 'normal',
      agent: { id: 'agent-reviewer', name: 'Reviewer' },
      allowedNextStepIds: ['implement', 'final'],
    } as any;
    const impl: ExecutableAgencyStep = {
      id: 'implement',
      name: 'Implementer',
      stepKind: 'normal',
      agent: { id: 'agent-impl', name: 'Implementer' },
      allowedNextStepIds: ['reviewer'],
    } as any;
    const completed: ExecutableAgencyStep = {
      id: 'final',
      name: 'Completed',
      stepKind: 'final',
      allowedNextStepIds: [],
    } as any;

    const { service, calls } = createService({
      implement: [routeTo('reviewer', 'draft v1'), routeTo('reviewer', 'draft v2')],
      reviewer: [routeTo('implement', 'fix validation'), routeTo('Finalizado', 'approved output', 'completed')],
    });
    const runtime = createRuntime();
    runtime.task.collaborationProtocolVersion = 3;

    const result = await service.executeStepSequence(runtime, [impl, reviewer, completed, terminalFailStep], 'start', {
      finalStepId: 'final',
      failStepId: 'fail',
      initialStepId: 'implement',
    });

    expect(calls.map((call) => call.stepId)).toEqual(['implement', 'reviewer', 'implement', 'reviewer']);
    expect(result.taskOutcome).toEqual({ label: 'concluído', output: 'approved output' });
  });

  it('propagates taskTitle, runs preCheck on normal QualityReviewer, and supports native send_task routing to Executor, Completed (+walkthrough), and Failed', async () => {
    const preCheckToolCalls: Array<{ toolName: string; args: Record<string, unknown> }> = [];
    const execStep: ExecutableAgencyStep = {
      id: 'executor',
      name: 'Executor',
      stepKind: 'normal',
      agent: { id: 'agent-exec', name: 'Executor' },
      allowedNextStepIds: ['reviewer', 'fail'],
    } as any;
    const reviewerStep: ExecutableAgencyStep = {
      id: 'reviewer',
      name: 'QualityReviewer',
      stepKind: 'normal',
      agent: { id: 'agent-reviewer', name: 'QualityReviewer' },
      maxRetries: 3,
      stationConfig: { preCheck: { toolName: 'check_suite', args: { scope: 'fast' } } },
      allowedNextStepIds: ['executor', 'final', 'fail'],
    } as any;
    const completedStep: ExecutableAgencyStep = {
      id: 'final',
      name: 'Completed',
      stepKind: 'final',
      allowedNextStepIds: [],
    } as any;

    const walkthroughText = 'Verified src/parser.ts and test/parser.test.ts (18/18 passing, 0 lint/typecheck errors, zero caveats).';
    const { service, calls } = createService({
      executor: [routeTo('reviewer', 'first draft'), routeTo('reviewer', 'fixed draft')],
      reviewer: [
        routeTo('executor', 'fix edge case in parser'),
        {
          output: 'Approved after rework.',
          sendTasks: [
            {
              instruction: 'Delivery approved.',
              targetStepId: 'Completed',
              label: 'concluído',
              walkthrough: walkthroughText,
            } as any,
          ],
        },
      ],
    });
    const runtime = createRuntime();
    runtime.task.collaborationProtocolVersion = 3;
    (runtime.task as any).title = 'Implement streaming parser';
    runtime.runPreCheckTool = async (toolName, args) => {
      preCheckToolCalls.push({ toolName, args });
      return { ok: true, passed: 18 };
    };

    const result = await service.executeStepSequence(runtime, [execStep, reviewerStep, completedStep, terminalFailStep], 'Build parser', {
      finalStepId: 'final',
      failStepId: 'fail',
      initialStepId: 'executor',
    });

    expect(calls.map((call) => call.stepId)).toEqual(['executor', 'reviewer', 'executor', 'reviewer']);
    expect(calls.every((call) => call.taskTitle === 'Implement streaming parser')).toBe(true);
    expect(preCheckToolCalls).toHaveLength(2);
    expect(calls[1].input).toContain('<station_precheck_evidence>');
    expect(result.taskOutcome).toMatchObject({
      label: 'concluído',
      output: 'Delivery approved.',
      terminalOutcome: {
        status: 'completed',
        summary: walkthroughText,
        walkthrough: walkthroughText,
      },
    });

    // Routing directly to Failed terminates cleanly without forcing extra rework cycles
    const failRun = createService({
      reviewer: [routeTo('Failed', 'Unrecoverable missing dependency', 'falha')],
    });
    const failRuntime = createRuntime();
    failRuntime.task.collaborationProtocolVersion = 3;
    const failResult = await failRun.service.executeStepSequence(failRuntime, [execStep, reviewerStep, completedStep, terminalFailStep], 'Audit', {
      finalStepId: 'final',
      failStepId: 'fail',
      initialStepId: 'reviewer',
    });
    expect(failRun.calls.map((call) => call.stepId)).toEqual(['reviewer']);
    expect(failResult.taskOutcome).toEqual({ label: 'falha', output: 'Unrecoverable missing dependency' });
  });

  it('supports continuousLoop lines across >15 cycles, resets quality_gate failure count per cycle, and blocks routing to Completed', async () => {
    const planner = {
      id: 'planner',
      name: 'Planner',
      description: 'Plan next edit',
      stepKind: 'normal' as const,
      allowedNextStepIds: ['implementer'],
      maxRetries: 1,
      agent: { id: 'a-plan', name: 'EnginePlanner' },
    };
    const implementer = {
      id: 'implementer',
      name: 'Implementer',
      description: 'Apply edit',
      stepKind: 'normal' as const,
      allowedNextStepIds: ['reviewer'],
      maxRetries: 1,
      agent: { id: 'a-impl', name: 'EngineImplementer' },
    };
    const reviewer = {
      id: 'reviewer',
      name: 'Reviewer',
      description: 'Deterministic check gate',
      stepKind: 'quality_gate' as const,
      returnStepId: 'implementer',
      allowedNextStepIds: ['evaluator'],
      maxRetries: 1,
      agent: { id: 'a-rev', name: 'EngineReviewer' },
    };
    const evaluator = {
      id: 'evaluator',
      name: 'Evaluator',
      description: 'Benchmark and propose new ideas',
      stepKind: 'normal' as const,
      allowedNextStepIds: ['planner', 'implementer', 'fail'],
      maxRetries: 1,
      agent: { id: 'a-eval', name: 'EngineEvaluator' },
    };

    const totalCycles = 14; // exceeds the non-loop maxVisitsPerStep (12)
    let evaluatorCount = 0;
    const { service, calls } = createService({
      planner: Array.from({ length: totalCycles }, (_, i) => routeTo('implementer', `plan #${i + 1}`)),
      implementer: Array.from({ length: totalCycles * 2 }, (_, i) => routeTo('reviewer', `edit #${i + 1}`)),
      // Fail once every 4th call to prove consecutiveGateFailures resets on pass instead of exhausting after cycle 2
      reviewer: Array.from({ length: totalCycles * 2 }, (_, i) =>
        i % 4 === 1 ? '{"status":"changes_required","feedback":"Fix minor check"}' : '{"status":"approved","feedback":"CHECK: PASS"}',
      ),
      evaluator: Array.from({ length: totalCycles }, () => {
        evaluatorCount += 1;
        if (evaluatorCount === totalCycles) {
          return routeTo('fail', 'Stopped after 14 cycles', 'falha');
        }
        return routeTo('planner', `cycle ${evaluatorCount} done, next idea`);
      }),
    });

    const runtime = createRuntime();
    const loopResult = await service.executeStepSequence(
      runtime,
      [planner, implementer, reviewer, evaluator, terminalFinalStep, terminalFailStep],
      'Start loop',
      {
        finalStepId: 'final',
        failStepId: 'fail',
        continuousLoop: true,
        initialStepId: 'planner',
      },
    );

    expect(loopResult.taskOutcome).toEqual({ label: 'falha', output: 'Stopped after 14 cycles' });
    expect(calls.filter((call) => call.stepId === 'evaluator')).toHaveLength(totalCycles);
    expect(calls.filter((call) => call.stepId === 'planner')).toHaveLength(totalCycles);

    // Explicitly verify attempting to send_task to Completed is blocked and nudged back into the loop
    const blockRun = createService({
      evaluator: [routeTo('Completed', 'Trying to finish', 'concluído'), routeTo('fail', 'Unrecoverable', 'falha')],
    });
    const blockRuntime = createRuntime();
    blockRuntime.task.collaborationProtocolVersion = 3;
    const blockResult = await blockRun.service.executeStepSequence(
      blockRuntime,
      [planner, implementer, reviewer, evaluator, terminalFinalStep, terminalFailStep],
      'Start loop',
      {
        finalStepId: 'final',
        failStepId: 'fail',
        continuousLoop: true,
        initialStepId: 'evaluator',
      },
    );
    expect(blockResult.taskOutcome?.label).toBe('falha');
  });

  it('sends a second explicit tool-calling reminder when the first nudge still omits send_task', async () => {
    const { service, calls } = createService({
      implement: ['plan ready', 'still plain text on nudge 1', routeTo('qa', 'routed on reminder 2')],
      qa: ['{"status":"approved","feedback":"ok"}'],
      finalize: [routeTo('final', 'shipped', 'concluído')],
    });
    const runtime = createRuntime();

    const result = await service.executeStepSequence(runtime, defaultSequenceSteps, 'initial input', defaultSequenceOptions);

    expect(result.taskOutcome?.label).toBe('concluído');
    const implCalls = calls.filter((call) => call.stepId === 'implement');
    expect(implCalls).toHaveLength(3);
    expect(implCalls[1].forceSendTaskHandoff).toBe(true);
    expect(implCalls[2].forceSendTaskHandoff).toBe(true);
    expect(implCalls[2].input).toContain('FINAL REMINDER');
  });

  it('deterministically auto-forwards to the sole non-fail destination when both nudges omit send_task, and fails on ambiguous multi-branch stations', async () => {
    const { service, calls } = createService({
      implement: ['implemented I26 cleanly', 'nudge 1 plain text', 'nudge 2 plain text'],
      qa: ['{"status":"approved","feedback":"CHECK: PASS"}'],
      finalize: ['final summary without send_task', 'nudge 1 plain text', 'nudge 2 plain text'],
    });
    const runtime = createRuntime();

    const result = await service.executeStepSequence(runtime, defaultSequenceSteps, 'initial input', defaultSequenceOptions);

    expect(result.taskOutcome?.label).toBe('concluído');
    expect(result.taskOutcome?.output).toContain('final summary without send_task');
    const qaCall = calls.find((call) => call.stepId === 'qa');
    expect(qaCall?.input).toContain('Aviso de fallback automático');
    expect(qaCall?.input).toContain('implemented I26 cleanly');

    // Ambiguous branching station (2 non-fail destinations) must NOT guess a branch; it routes to Failed.
    const branchStep: ExecutableAgencyStep = {
      id: 'branch',
      name: 'Brancher',
      order: 0,
      agent: { id: 'agent-branch', name: 'Brancher' },
      allowedNextStepIds: ['implement', 'finalize', 'fail'],
    } as any;
    const ambiguous = createService({
      branch: ['could go either way', 'still no tool 1', 'still no tool 2'],
    });
    const ambResult = await ambiguous.service.executeStepSequence(
      createRuntime(),
      [branchStep, implementStep, finalizeStep, terminalFinalStep, terminalFailStep],
      'input',
      { finalStepId: 'final', failStepId: 'fail', initialStepId: 'branch' },
    );
    expect(ambResult.taskOutcome?.label).toBe('falha');
  });

  it('runs a full-tool continuation recovery turn before restricting to send_task when output contains raw unexecuted tool markup', async () => {
    const { service, calls } = createService({
      finalize: [
        'Inspecting shader...\n<tool_call>\n<parameter=execute_tools>\n<parameter=code_mode>true</parameter>\n</tool_call>',
        routeTo('final', 'created follow-up task and completed', 'concluído'),
      ],
    });
    const runtime = createRuntime();

    const result = await service.executeStepSequence(runtime, [finalizeStep, terminalFinalStep, terminalFailStep], 'input', finalizeSequenceOptions);

    expect(result.taskOutcome?.label).toBe('concluído');
    expect(calls).toHaveLength(2);
    expect(calls[1].forceSendTaskHandoff).toBe(false);
    expect(calls[1].input).toContain('only that trailing markup was NOT executed');
    expect(calls[1].input).toContain('Do not duplicate actions that already succeeded');

    // Also recover when the model hallucinates <function_results> without executing a real tool
    const fakeResultRun = createService({
      finalize: [
        'Now I will create the task:\n<function_results>\n<result><name>execute_tools</name><output>ok</output></result>\n</function_results>',
        routeTo('final', 'actually executed create_task and completed', 'concluído'),
      ],
    });
    const fakeRes = await fakeResultRun.service.executeStepSequence(
      createRuntime(),
      [finalizeStep, terminalFinalStep, terminalFailStep],
      'input',
      finalizeSequenceOptions,
    );
    expect(fakeRes.taskOutcome?.label).toBe('concluído');
    expect(fakeResultRun.calls).toHaveLength(2);
    expect(fakeResultRun.calls[1].forceSendTaskHandoff).toBe(false);

    // Also recover when the model emits spaced pseudo-XML or DeepSeek DSML markup
    const spacedXmlRun = createService({
      finalize: [
        'Queueing I35:\n< tool calls >\n< tool call >\n< function call name = "execute_tools" >\n< parameter name = "name" > create_task </ parameter >\n</ function call >\n</ tool calls >',
        routeTo('final', 'queued I35 cleanly via native execute_tools and completed', 'concluído'),
      ],
    });
    const spacedRes = await spacedXmlRun.service.executeStepSequence(
      createRuntime(),
      [finalizeStep, terminalFinalStep, terminalFailStep],
      'input',
      finalizeSequenceOptions,
    );
    expect(spacedRes.taskOutcome?.label).toBe('concluído');
    expect(spacedXmlRun.calls).toHaveLength(2);
    expect(spacedXmlRun.calls[1].forceSendTaskHandoff).toBe(false);
  });

  it('unlocks full station tools after a HOOK_BLOCKED send_task nudge and never auto-forwards past a blocked hook or raw tool markup', async () => {
    // 1. Nudge 1 (send_task-only) gets HOOK_BLOCKED -> immediately unlocks full tools (forceSendTaskHandoff=false) and routes cleanly
    const recoveredRun = createService({
      finalize: [
        'Appended I35 to ideas.md.',
        {
          output: '',
          sendTasks: [],
          blockedSendTaskReason: 'LOOP GUARD BLOCKED: call execute_tools({ name: "create_task" }) before send_task.',
        },
        routeTo('final', 'Queued I35 via create_task and completed.', 'concluído'),
      ],
    });
    const recoveredResult = await recoveredRun.service.executeStepSequence(
      createRuntime(),
      [finalizeStep, terminalFinalStep, terminalFailStep],
      'input',
      finalizeSequenceOptions,
    );
    expect(recoveredResult.taskOutcome?.label).toBe('concluído');
    expect(recoveredRun.calls).toHaveLength(3);
    expect(recoveredRun.calls[1].forceSendTaskHandoff).toBe(true);
    expect(recoveredRun.calls[2].forceSendTaskHandoff).toBe(false);
    expect(recoveredRun.calls[2].input).toContain('blocked by a station lifecycle hook');
    expect(recoveredRun.calls[2].input).toContain('LOOP GUARD BLOCKED');

    // 2. If full-tool recovery still fails to satisfy the hook, do NOT run a 2nd send_task-only nudge
    //    and do NOT silently auto-forward to Completed — route to Failed instead.
    const stillBlockedRun = createService({
      finalize: [
        'Appended I35 to ideas.md.',
        {
          output: '',
          sendTasks: [],
          blockedSendTaskReason: 'LOOP GUARD BLOCKED: no queued follow-up task found.',
        },
        {
          output: 'Still did not queue follow-up task.',
          sendTasks: [],
          blockedSendTaskReason: 'LOOP GUARD BLOCKED: no queued follow-up task found.',
        },
      ],
    });
    const stillBlockedResult = await stillBlockedRun.service.executeStepSequence(
      createRuntime(),
      [finalizeStep, terminalFinalStep, terminalFailStep],
      'input',
      finalizeSequenceOptions,
    );
    expect(stillBlockedResult.taskOutcome?.label).toBe('falha');
    expect(stillBlockedResult.taskOutcome?.output).toContain('blocked from calling send_task by a lifecycle hook');
    expect(stillBlockedRun.calls).toHaveLength(3);
    expect(stillBlockedRun.calls[1].forceSendTaskHandoff).toBe(true);
    expect(stillBlockedRun.calls[2].forceSendTaskHandoff).toBe(false);

    // 3. Unresolved raw tool markup must also never be silently auto-forwarded to Completed.
    const unresolvedMarkupRun = createService({
      finalize: [
        '< tool calls >< function call name = "execute_tools" ></ tool calls >',
        '< execute_tools >still raw xml</ execute_tools >',
        'still no send_task',
        'still no send_task 2',
      ],
    });
    const unresolvedMarkupResult = await unresolvedMarkupRun.service.executeStepSequence(
      createRuntime(),
      [finalizeStep, terminalFinalStep, terminalFailStep],
      'input',
      finalizeSequenceOptions,
    );
    expect(unresolvedMarkupResult.taskOutcome?.label).toBe('falha');
  });

  it('routes to Failed instead of auto-forwarding to Completed when send_task protocol nudges fail with model/provider errors', async () => {
    const { service, calls } = createService({
      finalize: [
        'Partial research output before provider OOM crash.',
        new Error('Agent "EngineIdeator" returned an empty response during task execution.'),
        new Error('Agent "EngineIdeator" returned an empty response during task execution.'),
      ],
    });
    const result = await service.executeStepSequence(createRuntime(), [finalizeStep, terminalFinalStep, terminalFailStep], 'input', finalizeSequenceOptions);
    expect(result.taskOutcome?.label).toBe('falha');
    expect(result.taskOutcome?.output).toContain('protocol nudge failed');
    expect(result.taskOutcome?.output).toContain('empty response');
    expect(calls).toHaveLength(3);
  });
});
