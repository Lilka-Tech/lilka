import { describe, expect, it, mock } from 'bun:test';
import {
  buildAgencyOrchestrationOperationalBlock,
  buildProtocolNudgeUserMessage,
} from '@/server/lilka/messages/domain/services/agency-orchestration-operational';
import { MIN_TERMINAL_WALKTHROUGH_CHARS, validateSendTaskRoute } from '@/server/lilka/messages/domain/services/send-task-route-validation';
import { ToolSetBuilderService } from '@/server/lilka/messages/domain/services/tool-set-builder.service';
import { GenerateTaskStepMessageUseCase } from '@/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case';
import { AgentAdapter } from '@/server/lilka/messages/outbound/adapters/agent.adapter';
import { ToolSetBuilderAdapter } from '@/server/lilka/messages/outbound/adapters/tool-set-builder.adapter';
import { QualityGateEvaluator } from '@/server/lilka/tasks/domain/services/quality-gate-evaluator.service';
import { StepPreparationService } from '@/server/lilka/tasks/domain/services/step-preparation.service';
import { StepStateManager } from '@/server/lilka/tasks/domain/services/step-state-manager.service';
import { TaskCancellationHandler } from '@/server/lilka/tasks/domain/services/task-cancellation-handler.service';
import { TaskLiveEventService } from '@/server/lilka/tasks/domain/services/task-live-event.service';
import { TaskProgressPublisher } from '@/server/lilka/tasks/domain/services/task-progress-publisher.service';
import { TaskStepTraversalService } from '@/server/lilka/tasks/domain/services/task-step-traversal.service';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import type { ExecutableAgencyStep, ExecutionRuntime } from '@/server/lilka/tasks/domain/use-cases/types';
import { DotAgentsCapabilityService } from '@/server/lilka/tools/application/services/dotagents-capability.service';
import { DotAgentsTaskCapabilityService } from '@/server/lilka/tools/application/services/dotagents-task-capability.service';
import { DOTAGENTS_SCRIPT_TOOLS } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { WorkspaceToolsMappers } from '@/server/lilka/tools/outbound/tools/workspace-mappers';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { createPinoLoggerMock } from '../../../../../utils/logger.mock';

const mockLogger = createPinoLoggerMock() as any;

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
  qualityGateResult: (
    taskId: string,
    step: ExecutableAgencyStep,
    result: { passed: boolean; feedback: string; walkthrough?: string | null },
    attempt: number,
  ) => ({
    kind: 'step.quality_gate.result',
    taskId,
    stepId: step.id,
    attempt,
    passed: result.passed,
    feedback: result.feedback,
    walkthrough: result.walkthrough ?? null,
  }),
} as any;

function createTraversalRuntime(overrides: Partial<ExecutionRuntime['task']> = {}): ExecutionRuntime {
  return {
    task: {
      id: 'task-walkthrough-1',
      type: 'agency',
      agencyId: 'line-1',
      status: 'running',
      input: 'Implement parser and validate',
      collaborationProtocolVersion: 3,
      ...overrides,
    } as any,
    usage: { tokensIn: 0, tokensOut: 0, costUsd: null },
    abortSignal: new AbortController().signal,
    abortTask: () => {},
    completedStepIds: new Set(),
    stepExecutions: [],
    attemptsByStep: new Map(),
    persist: async () => null,
    agencyStack: ['line-1'],
    invocationPath: [],
    messageService: {} as any,
  };
}

type MockStepResponse =
  | string
  | {
      output: string;
      sendTasks?: Array<{
        instruction: string;
        targetStepId?: string | null;
        label?: string;
        observations?: string;
        artifacts?: string[];
        verification?: string;
        walkthrough?: string;
      }>;
    };

function createTraversalHarness(outputs: Record<string, MockStepResponse[]>) {
  const calls: Array<{ stepId: string; input: string; completionMode?: string; attemptId?: string | null }> = [];
  const abortRegistry = { isTimedOut: () => false, refreshTimeout: () => {} };
  const publisher = new TaskProgressPublisher({ publishTask: () => {}, publish: () => {} } as any, eventMapper);
  const service = new TaskStepTraversalService(
    {
      generateStepMessage: async (input: { stepId: string; input: string; completionMode?: string; attemptId?: string | null }) => {
        calls.push({ stepId: input.stepId, input: input.input, completionMode: input.completionMode, attemptId: input.attemptId });
        const queue = outputs[input.stepId] ?? [];
        const next = queue.shift();
        if (next === undefined) throw new Error(`No mocked output for step ${input.stepId}`);
        return {
          messageId: `msg-${calls.length}`,
          output: typeof next === 'string' ? next : next.output,
          sendTasks: typeof next === 'string' ? undefined : next.sendTasks,
          usage: { tokensIn: 10, tokensOut: 10, costUsd: 0 },
        };
      },
    } as any,
    { queryAgencyById: async () => null } as any,
    new TaskCancellationHandler(mockLogger, abortRegistry as any),
    publisher,
    new StepPreparationService(),
    new StepStateManager(publisher, abortRegistry as any),
    new QualityGateEvaluator(),
    {
      ensureTerminalSteps: async () => {},
      resolveFinalStepId: (steps: ExecutableAgencyStep[]) => steps.find((step) => step.stepKind === 'final')?.id ?? null,
      resolveFailStepId: (steps: ExecutableAgencyStep[]) => steps.find((step) => step.stepKind === 'fail')?.id ?? null,
    } as any,
    mockLogger,
  );
  return { service, calls };
}

describe('Track C — Mandatory walkthrough, rich create_task output & dynamic model inheritance', () => {
  describe('1. send_task terminal walkthrough enforcement', () => {
    const catalog = [
      { id: 'step-impl', name: 'Executor' },
      { id: 'step-val', name: 'Validator' },
      { id: 'step-final', name: 'Completed' },
      { id: 'step-fail', name: 'Failed' },
    ];

    it('rejects terminal Completed send_task without substantive walkthrough via validateSendTaskRoute and ToolSetBuilderAdapter', async () => {
      expect(MIN_TERMINAL_WALKTHROUGH_CHARS).toBe(20);

      const directRejected = validateSendTaskRoute({
        completionMode: 'task_terminal',
        finalStepId: 'step-final',
        failStepId: 'step-fail',
        allowedNextStepIds: ['step-final', 'step-fail'],
        targetStepId: 'Completed',
        label: 'completed',
        walkthrough: 'short',
        requireTerminalWalkthrough: true,
        catalog,
      });
      expect(directRejected).toEqual({
        success: false,
        code: 'SEND_TASK_WALKTHROUGH_REQUIRED',
        error:
          'Completing a Line requires a substantive `walkthrough` summarizing delivered changes/artifacts, tests/validations executed with real outcomes, requirements verified, and any caveats.',
        nextStep: 'Call send_task again with a detailed `walkthrough` field (>= 20 characters).',
      });

      const adapter = new ToolSetBuilderAdapter(mockLogger, new ToolSetBuilderService(mockLogger), { build: async () => ({}) } as any);
      const terminalTools = (await adapter.buildToolSet([], {
        taskContext: {
          taskId: 'task-1',
          stepId: 'step-val',
          agencyId: 'line-1',
          completionMode: 'task_terminal',
          terminalStep: true,
          finalStepId: 'step-final',
          failStepId: 'step-fail',
          allowedNextStepIds: ['step-final', 'step-fail'],
          stepCatalog: catalog,
        },
      })) as Record<string, any>;

      const missingResult = await terminalTools.send_task.execute({
        instruction: 'Finished all work.',
        targetStepId: 'Completed',
        label: 'completed',
      });
      expect(missingResult).toMatchObject({ success: false, code: 'SEND_TASK_WALKTHROUGH_REQUIRED' });

      const validResult = await terminalTools.send_task.execute({
        instruction: 'Finished all work.',
        targetStepId: 'Completed',
        label: 'completed',
        walkthrough: 'Updated src/parser.ts and added unit tests in test/parser.test.ts (14/14 passing, 0 lint errors).',
      });
      expect(validResult).toMatchObject({ success: true, targetStepId: 'step-final' });

      // Failure & cancellation do NOT require walkthrough
      const failResult = await terminalTools.send_task.execute({
        instruction: 'Blocked by missing credentials.',
        targetStepId: 'Failed',
        label: 'falha',
      });
      expect(failResult).toMatchObject({ success: true, targetStepId: 'step-fail' });

      const cancelResult = await terminalTools.send_task.execute({
        instruction: 'Cancelled by request.',
        targetStepId: 'Completed',
        label: 'cancelado',
      });
      expect(cancelResult).toMatchObject({ success: true, targetStepId: 'step-final' });

      // subagency_terminal does NOT require walkthrough
      const subTools = (await adapter.buildToolSet([], {
        taskContext: {
          taskId: 'task-1',
          stepId: 'step-val',
          agencyId: 'sub-line-1',
          completionMode: 'subagency_terminal',
          canExitSubagency: true,
          finalStepId: 'step-final',
          failStepId: 'step-fail',
          allowedNextStepIds: ['step-final', 'step-fail'],
          stepCatalog: catalog,
        },
      })) as Record<string, any>;

      const subResult = await subTools.send_task.execute({
        instruction: 'Sub-line work finished.',
        targetStepId: 'Completed',
        label: 'concluído',
      });
      expect(subResult).toMatchObject({ success: true, targetStepId: 'step-final' });

      // Intermediate handoff does NOT require walkthrough
      const handoffTools = (await adapter.buildToolSet([], {
        taskContext: {
          taskId: 'task-1',
          stepId: 'step-impl',
          agencyId: 'line-1',
          completionMode: 'handoff',
          finalStepId: 'step-final',
          failStepId: 'step-fail',
          allowedNextStepIds: ['step-val'],
          stepCatalog: catalog,
        },
      })) as Record<string, any>;

      const handoffResult = await handoffTools.send_task.execute({
        instruction: 'Validate the changes.',
        targetStepId: 'Validator',
      });
      expect(handoffResult).toMatchObject({ success: true, targetStepId: 'step-val' });
    });

    it('documents REQUIRED walkthrough in terminal operational prompts, protocol nudges, and quality_gate protocol', () => {
      const terminalBlock = buildAgencyOrchestrationOperationalBlock({
        completionMode: 'task_terminal',
        finalStepId: 'step-final',
      });
      expect(terminalBlock).toContain('`walkthrough` is REQUIRED');

      const terminalNudge = buildProtocolNudgeUserMessage({
        completionMode: 'task_terminal',
        workOutput: 'Done implementing.',
      });
      expect(terminalNudge).toContain('walkthrough (REQUIRED');

      const gateBlock = buildAgencyOrchestrationOperationalBlock({
        completionMode: 'quality_gate',
      });
      expect(gateBlock).toContain('"walkthrough"` is REQUIRED');
    });
  });

  describe('2. QualityGateEvaluator walkthrough extraction', () => {
    const evaluator = new QualityGateEvaluator();

    it('extracts walkthrough from fenced and bare approval JSON payloads', () => {
      const fenced = evaluator.evaluate(
        [
          'Verified everything.',
          '```json',
          '{ "status": "approved", "feedback": "Checks green", "walkthrough": "Modified src/a.ts; bun test 8/8 passed; zero caveats." }',
          '```',
        ].join('\n'),
      );
      expect(fenced).toEqual({
        passed: true,
        feedback: 'Checks green',
        walkthrough: 'Modified src/a.ts; bun test 8/8 passed; zero caveats.',
      });

      const bare = evaluator.evaluate(
        '{"passed": true, "feedback": "Looks solid", "walkthrough": "Delivered endpoint in src/api.ts and verified curl smoke tests."}',
      );
      expect(bare).toEqual({
        passed: true,
        feedback: 'Looks solid',
        walkthrough: 'Delivered endpoint in src/api.ts and verified curl smoke tests.',
      });

      expect(evaluator.extractWalkthrough('{"walkthrough":"Only walkthrough object with enough detail for verification."}')).toBe(
        'Only walkthrough object with enough detail for verification.',
      );
    });
  });

  describe('3. TaskStepTraversalService terminal quality_gate walkthrough nudge & fallback synthesis', () => {
    const executorStep: ExecutableAgencyStep = {
      id: 'exec',
      name: 'Executor',
      stepKind: 'normal',
      agent: { id: 'a-exec', name: 'Executor' },
      allowedNextStepIds: ['gate'],
    } as any;
    const gateStep: ExecutableAgencyStep = {
      id: 'gate',
      name: 'QualityReviewer',
      stepKind: 'quality_gate',
      agent: { id: 'a-rev', name: 'QualityReviewer' },
      returnStepId: 'exec',
      maxRetries: 2,
      allowedNextStepIds: ['exec', 'final'],
    } as any;
    const finalStep: ExecutableAgencyStep = {
      id: 'final',
      name: 'Completed',
      stepKind: 'final',
      allowedNextStepIds: [],
    } as any;
    const failStep: ExecutableAgencyStep = {
      id: 'fail',
      name: 'Failed',
      stepKind: 'fail',
      allowedNextStepIds: [],
    } as any;

    it('nudges once when a terminal quality_gate approves without walkthrough and persists the returned walkthrough', async () => {
      const nudgedWalkthrough =
        'Delivered src/parser.ts and test/parser.test.ts; ran bun test (15/15 passed) and typecheck (0 errors); all edge cases verified with no caveats.';
      const { service, calls } = createTraversalHarness({
        exec: [
          {
            output: '',
            sendTasks: [
              {
                instruction: 'Review parser implementation.',
                targetStepId: 'gate',
                observations: 'Implemented streaming parser and unit tests.',
                artifacts: ['src/parser.ts', 'test/parser.test.ts'],
                verification: 'bun test: 15/15 passed',
              },
            ],
          },
        ],
        gate: [
          '{"status":"approved","feedback":"All checks pass cleanly."}',
          JSON.stringify({ status: 'approved', feedback: 'All checks pass cleanly.', walkthrough: nudgedWalkthrough }),
        ],
      });
      const runtime = createTraversalRuntime();

      const result = await service.executeStepSequence(runtime, [executorStep, gateStep, finalStep, failStep], 'Build parser', {
        finalStepId: 'final',
        failStepId: 'fail',
        initialStepId: 'exec',
      });

      expect(calls.map((c) => c.stepId)).toEqual(['exec', 'gate', 'gate']);
      expect(calls[2].completionMode).toBe('quality_gate');
      expect(calls[2].attemptId).toBe(calls[1].attemptId);
      expect(calls[2].input).toContain('"walkthrough"');

      // Work station empty output was filled from observations/instruction
      const execRecord = runtime.stepExecutions.find((r) => r.stepId === 'exec');
      expect(execRecord?.output).toBe('Implemented streaming parser and unit tests.');

      const gateRecord = runtime.stepExecutions.find((r) => r.stepId === 'gate');
      expect(gateRecord?.walkthrough).toBe(nudgedWalkthrough);
      expect(result.taskOutcome?.label).toBe('concluído');
      expect(result.taskOutcome?.terminalOutcome).toMatchObject({
        status: 'completed',
        summary: nudgedWalkthrough,
        walkthrough: nudgedWalkthrough,
      });
    });

    it('synthesizes a structured fallback walkthrough when the nudge still omits walkthrough', async () => {
      const { service, calls } = createTraversalHarness({
        exec: [
          {
            output: 'Done.',
            sendTasks: [
              {
                instruction: 'Ready for gate.',
                targetStepId: 'gate',
                observations: 'Added retry jitter helper and regression tests.',
                artifacts: ['src/retry.ts', 'test/retry.test.ts'],
                verification: 'bun test retry.test.ts: 9/9 passed',
              },
            ],
          },
        ],
        gate: [
          '{"status":"approved","feedback":"Verified retry bounds and test coverage."}',
          '{"status":"approved","feedback":"Still approved without walkthrough."}',
        ],
      });
      const runtime = createTraversalRuntime();

      const result = await service.executeStepSequence(runtime, [executorStep, gateStep, finalStep, failStep], 'Add jitter', {
        finalStepId: 'final',
        failStepId: 'fail',
        initialStepId: 'exec',
      });

      // Exactly 1 nudge, never loops
      expect(calls.map((c) => c.stepId)).toEqual(['exec', 'gate', 'gate']);
      const walkthrough = result.taskOutcome?.terminalOutcome?.walkthrough ?? '';
      expect(walkthrough.length).toBeGreaterThanOrEqual(MIN_TERMINAL_WALKTHROUGH_CHARS);
      expect(walkthrough).toContain('Verified retry bounds and test coverage.');
      expect(walkthrough).toContain('src/retry.ts');
      expect(walkthrough).toContain('bun test retry.test.ts: 9/9 passed');
      expect(walkthrough).not.toMatch(/^\s*\{.*"status"\s*:/);
      expect(runtime.stepExecutions.find((r) => r.stepId === 'gate')?.walkthrough).toBe(walkthrough);
    });
  });

  describe('4. DotAgentsTaskCapabilityService.create clean input, title, originModelId & rich delivery payload', () => {
    it('passes caller input cleanly unmodified, captures originModelId via DotAgentsCapabilityService, and returns rich walkthrough/artifacts/verifications/steps', async () => {
      const liveEvents = new TaskLiveEventService(mockLogger);
      const lineId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const createdPayloads: any[] = [];
      const taskState: any = {
        id: 'task-rich-line',
        type: 'agency',
        status: 'pending',
        agencyId: lineId,
        projectId: 'proj-1',
        input: '',
        output: null,
        stepExecutions: [],
        terminalOutcome: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const createTask = {
        execute: mock(async (payload: any) => {
          createdPayloads.push(payload);
          taskState.title = payload.title ?? null;
          taskState.input = payload.input;
          taskState.context = payload.context;
          return { task: taskState };
        }),
      };
      const executeTask = {
        execute: mock(async (taskId: string) => {
          taskState.status = 'completed';
          // Deliberately set task.output to raw escaped JSON without walkthrough so fallback synthesis is exercised!
          taskState.output = '[concluído] {"status":"approved","feedback":"All requirements verified cleanly."}';
          taskState.stepExecutions = [
            {
              stepId: 's-plan',
              stepName: 'Planner',
              agentName: 'Planner',
              status: 'completed',
              attempt: 1,
              input: 'brief',
              output: null,
              observations: 'Scoped 2 files and 4 acceptance criteria.',
              artifacts: ['src/feature.ts'],
            },
            {
              stepId: 's-exec',
              stepName: 'Executor',
              agentName: 'Executor',
              status: 'completed',
              attempt: 1,
              input: 'plan',
              output: 'Implemented feature',
              observations: 'Implemented feature and unit tests.',
              artifacts: ['src/feature.ts', 'test/feature.test.ts'],
              verification: 'tsc --noEmit: 0 errors',
            },
            {
              stepId: 's-val',
              stepName: 'Validator',
              agentName: 'Validator',
              status: 'completed',
              attempt: 1,
              input: 'validate',
              output: null,
              observations: 'All unit and edge-case tests passed.',
              artifacts: ['test/feature.test.ts', 'test/edge.test.ts'],
              verification: 'bun test: 22/22 passed',
            },
            {
              stepId: 's-rev',
              stepName: 'QualityReviewer',
              agentName: 'QualityReviewer',
              status: 'completed',
              attempt: 1,
              input: 'review',
              output: '{"status":"approved","feedback":"All requirements verified cleanly."}',
              verification: 'Independent diff audit passed',
              validation: { status: 'approved', feedback: 'All requirements verified cleanly.' },
            },
          ];
          liveEvents.publish(taskId, { source: 'task', kind: 'task.completed', type: 'done', taskId, status: 'completed' as any });
        }),
      };

      const taskCapService = new DotAgentsTaskCapabilityService(
        { findById: mock(async () => taskState) } as any,
        createTask as any,
        new WorkspaceToolsMappers(),
        undefined,
        executeTask as any,
        undefined,
        liveEvents,
      );

      // Wire through DotAgentsCapabilityService to verify activeModel propagation!
      const capService = Object.assign(Object.create(DotAgentsCapabilityService.prototype), {
        taskCapability: taskCapService,
      }) as DotAgentsCapabilityService;
      const tasksApi = capService.build(['tasks'], {
        projectId: 'proj-1',
        activeModel: { id: 'model-turn-active' } as any,
      }).tasks as any;

      const originalBrief = 'Build feature X with strict invariants and full test coverage.';
      const yielded: any[] = [];
      for await (const chunk of tasksApi.create(
        { lineId, title: 'Feature X delivery', input: originalBrief },
        { projectId: 'proj-1', agentId: 'lilkagent-1', conversationId: 'conv-1', taskId: null },
      )) {
        yielded.push(chunk);
      }

      // 1. Input passed straight through unmodified and title preserved
      expect(createdPayloads).toHaveLength(1);
      expect(createdPayloads[0].title).toBe('Feature X delivery');
      expect(createdPayloads[0].input).toBe(originalBrief);
      // 2. originModelId & originAgentId captured from scope
      expect(createdPayloads[0].context).toEqual({
        originAgentId: 'lilkagent-1',
        originModelId: 'model-turn-active',
      });

      // 3. Rich terminal payload
      const finalResult = yielded.at(-1);
      expect(finalResult.success).toBe(true);
      expect(finalResult.title).toBe('Feature X delivery');
      expect(finalResult.artifacts).toEqual(['src/feature.ts', 'test/feature.test.ts', 'test/edge.test.ts']);
      expect(finalResult.verifications).toEqual([
        { station: 'Executor', attempt: 1, verification: 'tsc --noEmit: 0 errors' },
        { station: 'Validator', attempt: 1, verification: 'bun test: 22/22 passed' },
        { station: 'QualityReviewer', attempt: 1, verification: 'Independent diff audit passed' },
      ]);
      expect(finalResult.verification).toBe(
        '[Executor] tsc --noEmit: 0 errors\n[Validator] bun test: 22/22 passed\n[QualityReviewer] Independent diff audit passed',
      );
      expect(typeof finalResult.walkthrough).toBe('string');
      expect(finalResult.walkthrough).toContain('src/feature.ts');
      expect(finalResult.walkthrough).toContain('bun test: 22/22 passed');
      expect(finalResult.walkthrough).not.toContain('{"status"');

      // Every completed station has a non-empty summary
      for (const step of finalResult.steps) {
        expect(typeof step.summary).toBe('string');
        expect(step.summary.length).toBeGreaterThan(0);
      }
      // Compact payload: no duplicate stepExecutions mirror and stays well below the 24 KiB tool-output pruner cap
      expect(finalResult.stepExecutions).toBeUndefined();
      expect(Buffer.byteLength(JSON.stringify(finalResult), 'utf8')).toBeLessThan(24 * 1024);

      liveEvents.onModuleDestroy();
    });

    it('keeps multi-station Line results with rework loops cleanly under the 24 KiB tool-output pruner threshold', async () => {
      const liveEvents = new TaskLiveEventService(mockLogger);
      const lineId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      const verboseLog = 'Detailed station trace line with code analysis and verification output. '.repeat(120);
      const longWalkthrough = '### Delivered\n- Updated src/module.ts\n### Verified\n- All unit and edge-case tests green.\n'.repeat(25);
      const taskState: any = {
        id: 'task-budget-line',
        type: 'agency',
        status: 'pending',
        agencyId: lineId,
        projectId: 'proj-1',
        input: 'Implement feature',
        output: verboseLog,
        stepExecutions: [],
        terminalOutcome: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const executeTask = {
        execute: mock(async (taskId: string) => {
          taskState.status = 'completed';
          taskState.output = verboseLog;
          taskState.terminalOutcome = {
            status: 'completed',
            summary: verboseLog,
            walkthrough: longWalkthrough,
          };
          taskState.stepExecutions = ['Planner', 'Executor', 'Validator', 'QualityReviewer', 'Executor', 'Validator', 'QualityReviewer'].map(
            (stepName, index) => ({
              stepId: `s-${index}`,
              stepName,
              agentName: stepName,
              status: 'completed',
              attempt: index >= 4 ? 2 : 1,
              input: verboseLog,
              output: verboseLog,
              observations: verboseLog,
              walkthrough: index === 6 ? longWalkthrough : null,
              artifacts: ['src/module.ts', 'test/module.test.ts'],
              verification: `Station ${stepName} check output: ${verboseLog.slice(0, 600)}`,
              validation: stepName === 'QualityReviewer' ? { status: index === 3 ? 'changes_required' : 'approved', feedback: verboseLog } : undefined,
            }),
          );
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

      const yielded: any[] = [];
      for await (const chunk of capability.create(
        { lineId, input: 'Implement feature' },
        { projectId: 'proj-1', agentId: 'lilkagent', conversationId: 'conv-1', taskId: null },
      )) {
        yielded.push(chunk);
      }

      const finalResult = yielded.at(-1);
      const serializedBytes = Buffer.byteLength(JSON.stringify(finalResult), 'utf8');
      expect(finalResult.success).toBe(true);
      expect(finalResult.walkthrough).toContain('### Delivered');
      expect(finalResult.stepExecutions).toBeUndefined();
      expect(finalResult.steps).toHaveLength(7);
      expect(serializedBytes).toBeLessThan(24 * 1024);

      liveEvents.onModuleDestroy();
    });

    it('propagates originModelId and normalizes title in CreateTaskUseCase and exposes rich create_task and toolUseMode schemas', async () => {
      const createTaskSeed = DOTAGENTS_SCRIPT_TOOLS.find((tool) => tool.slug === 'create_task');
      expect(createTaskSeed).toBeDefined();
      expect(String(createTaskSeed!.definition.description)).toContain('verifications');
      expect(String(createTaskSeed!.definition.description)).toContain('walkthrough');
      expect(String(createTaskSeed!.definition.description)).toContain('wait=true');
      expect(String(createTaskSeed!.definition.description)).toContain('wait=false');

      for (const slug of ['create_agent', 'update_agent']) {
        const seed = DOTAGENTS_SCRIPT_TOOLS.find((tool) => tool.slug === slug);
        const agentParams = seed?.definition.parameters as { properties?: Record<string, any> };
        expect(agentParams?.properties?.toolUseMode?.enum).toEqual(['progressive', 'tool_names']);
      }

      let persistedPayload: any;
      const useCase = new CreateTaskUseCase(
        {
          findById: async (id: string) =>
            id === 'parent-task'
              ? {
                  id: 'parent-task',
                  projectId: 'proj-1',
                  context: { originConversationId: 'conv-1', originAgentId: 'agent-root', originModelId: 'model-origin-99', currentPath: '/tmp/repo' },
                }
              : null,
          create: async (payload: any) => {
            persistedPayload = payload;
            return { id: 'child-task', ...payload };
          },
        } as any,
        { execute: async () => {} } as any,
        {} as any,
        {} as any,
        mockLogger,
        { findOne: async () => null } as any,
        { currentSelection: async () => null } as any,
        {} as any,
        {} as any,
      );

      await useCase.execute({
        type: TaskType.AGENT,
        title: '  Child feature delivery  ',
        agentId: 'agent-child',
        spawnedByTaskId: 'parent-task',
        input: 'Child work',
        autoStart: false,
      });

      expect(persistedPayload.title).toBe('Child feature delivery');
      expect(persistedPayload.context).toMatchObject({
        originConversationId: 'conv-1',
        originAgentId: 'agent-root',
        originModelId: 'model-origin-99',
        currentPath: '/tmp/repo',
      });

      await useCase.execute({
        type: TaskType.AGENT,
        title: '   ',
        agentId: 'agent-child',
        input: 'Blank title',
        autoStart: false,
      });
      expect(persistedPayload.title).toBeNull();
    });

    it('resolves dependsOnTaskId="current", forwards useWorktree=false, and skips blocking wait to prevent self-deadlock', async () => {
      const createdPayloads: any[] = [];
      const lineId = '3496005b-ce1a-4578-8adc-d911dc1de33d';
      const createTaskMock = {
        execute: mock(async (payload: any) => {
          createdPayloads.push(payload);
          return {
            task: {
              id: 'queued-task-1',
              type: payload.type,
              title: payload.title,
              status: 'pending',
              agencyId: payload.agencyId,
              dependsOnTaskId: payload.dependsOnTaskId ?? null,
            },
          };
        }),
      };

      const capability = new DotAgentsTaskCapabilityService(
        { findById: mock(async () => null) } as any,
        createTaskMock as any,
        new WorkspaceToolsMappers(),
      ).build({ projectId: 'proj-1' }) as any;

      const yielded: any[] = [];
      for await (const chunk of capability.create(
        { lineId, title: 'I26: IDX_SPLITS=32', input: 'Test IDX_SPLITS=32', dependsOnTaskId: 'current', useWorktree: false },
        { projectId: 'proj-1', agentId: 'ideator', conversationId: null, taskId: 'current-running-task-id' },
      )) {
        yielded.push(chunk);
      }

      expect(createdPayloads).toHaveLength(1);
      expect(createdPayloads[0]).toMatchObject({
        type: 'agency',
        title: 'I26: IDX_SPLITS=32',
        agencyId: lineId,
        dependsOnTaskId: 'current-running-task-id',
        spawnedByTaskId: 'current-running-task-id',
        useWorktree: false,
      });
      expect(yielded).toHaveLength(1);
      expect(yielded[0]).toMatchObject({
        success: true,
        id: 'queued-task-1',
        status: 'pending',
        dependsOnTaskId: 'current-running-task-id',
      });
    });
  });

  describe('5. GenerateTaskStepMessageUseCase dynamic model inheritance', () => {
    const modelOrigin = { id: 'model-origin', name: 'Origin Model' } as any;
    const modelPinned = { id: 'model-pinned', name: 'Pinned Model' } as any;
    const modelFree = { id: 'model-free', name: 'Lilka Free' } as any;
    const modelOriginAgent = { id: 'model-from-agent', name: 'Origin Agent Model' } as any;

    function createUseCase() {
      return Object.assign(Object.create(GenerateTaskStepMessageUseCase.prototype), {
        modelsRepository: {
          findById: async (id: string) => (id === modelOrigin.id ? modelOrigin : null),
        },
        agentService: {
          queryAgentById: async (id: string) =>
            id === 'origin-agent'
              ? {
                  id: 'origin-agent',
                  model: modelOriginAgent,
                  resolvedExecutionSequence: [{ type: 'model', id: modelOriginAgent.id, entity: modelOriginAgent }],
                }
              : null,
        },
      }) as any;
    }

    it('inherits originModelId when station agent has an empty executionSequence', async () => {
      const useCase = createUseCase();
      const entries = await useCase.resolveTaskStepExecutionSequence(
        { id: 'station-agent', resolvedExecutionSequence: [], executionSequence: [] },
        { originModelId: modelOrigin.id, originAgentId: 'origin-agent' },
      );
      expect(entries).toEqual([{ type: 'model', id: modelOrigin.id, entity: modelOrigin }]);
    });

    it('falls back to originAgentId when station agent has empty executionSequence and originModelId is absent', async () => {
      const useCase = createUseCase();
      const entries = await useCase.resolveTaskStepExecutionSequence(
        { id: 'station-agent', resolvedExecutionSequence: [], executionSequence: [] },
        { originAgentId: 'origin-agent' },
      );
      expect(entries).toEqual([{ type: 'model', id: modelOriginAgent.id, entity: modelOriginAgent }]);
    });

    it('overrides lilkaFreeRouting station agents with originModelId when caller turn model is known', async () => {
      const useCase = createUseCase();
      const entries = await useCase.resolveTaskStepExecutionSequence(
        {
          id: 'free-station-agent',
          lilkaFreeRouting: true,
          model: modelFree,
          resolvedExecutionSequence: [{ type: 'model', id: modelFree.id, entity: modelFree }],
        },
        { originModelId: modelOrigin.id },
      );
      expect(entries).toEqual([{ type: 'model', id: modelOrigin.id, entity: modelOrigin }]);
    });

    it('ALWAYS preserves an explicitly configured non-free model on a station agent', async () => {
      const useCase = createUseCase();
      const entries = await useCase.resolveTaskStepExecutionSequence(
        {
          id: 'pinned-station-agent',
          lilkaFreeRouting: false,
          model: modelPinned,
          resolvedExecutionSequence: [{ type: 'model', id: modelPinned.id, entity: modelPinned }],
        },
        { originModelId: modelOrigin.id, originAgentId: 'origin-agent' },
      );
      expect(entries).toEqual([{ type: 'model', id: modelPinned.id, entity: modelPinned }]);
    });

    it('AgentAdapter permits model-agnostic station agents when allowUnconfiguredModel is true while still rejecting standalone unconfigured agents', async () => {
      const modelAgnosticAgent = {
        id: 'station-agent-1',
        name: 'Planner',
        type: 'internal',
        model: null,
        executionSequence: [],
        resolvedExecutionSequence: [],
      };
      const adapter = new AgentAdapter(
        { info: () => undefined, debug: () => undefined, error: () => undefined } as never,
        { execute: async () => modelAgnosticAgent } as never,
        { resolve: async (agent: unknown) => agent } as never,
      );

      await expect(adapter.queryAgentById('station-agent-1')).rejects.toThrow('Agent station-agent-1 has no model configured');
      const allowed = await adapter.queryAgentById('station-agent-1', { allowUnconfiguredModel: true });
      expect(allowed.id).toBe('station-agent-1');
      expect(allowed.model).toBeNull();
    });
  });
});
