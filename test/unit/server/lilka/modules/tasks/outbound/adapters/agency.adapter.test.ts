import { describe, expect, it } from 'bun:test';
import { QualityGateEvaluator } from '@/server/lilka/tasks/domain/services/quality-gate-evaluator.service';
import { StepPreparationService } from '@/server/lilka/tasks/domain/services/step-preparation.service';
import { StepStateManager } from '@/server/lilka/tasks/domain/services/step-state-manager.service';
import { TaskCancellationHandler } from '@/server/lilka/tasks/domain/services/task-cancellation-handler.service';
import { TaskProgressPublisher } from '@/server/lilka/tasks/domain/services/task-progress-publisher.service';
import { TaskStepTraversalService } from '@/server/lilka/tasks/domain/services/task-step-traversal.service';
import type { ExecutableAgencyStep, ExecutionRuntime } from '@/server/lilka/tasks/domain/use-cases/types';
import { AgencyAdapter } from '@/server/lilka/tasks/outbound/adapters/agency.adapter';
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

describe('AgencyAdapter', () => {
  it('preserves returnStepId through toSharedStep and routes quality_gate rejection back to returnStation when allowedNextStepIds is forward-only', async () => {
    const adapter = new AgencyAdapter(logger, {
      execute: async () => ({
        id: 'line-1',
        name: 'FeatureDeliveryLine',
        description: 'Build and review',
        outputPath: './output',
        outputFormat: 'md',
        parentAgencyId: null,
        entryStepId: 'impl',
        cloudEnabled: false,
        steps: [
          {
            id: 'impl',
            name: 'Implementer',
            stepKind: 'normal',
            agent: { id: 'agent-impl', name: 'Implementer' },
            allowedNextStepIds: ['gate'],
            maxRetries: 1,
          },
          {
            id: 'gate',
            name: 'ReviewGate',
            stepKind: 'quality_gate',
            agent: { id: 'agent-review', name: 'Reviewer' },
            returnStepId: 'impl',
            allowedNextStepIds: ['final'],
            maxRetries: 2,
            stationConfig: {
              onMaxRetriesExceeded: 'fail',
              preCheck: { command: 'bun test', timeoutMs: 30_000 },
            },
          },
          {
            id: 'final',
            name: 'Completed',
            stepKind: 'final',
            allowedNextStepIds: [],
          },
          {
            id: 'fail',
            name: 'Failed',
            stepKind: 'fail',
            allowedNextStepIds: [],
          },
        ],
      }),
    } as any);

    const shared = await adapter.queryAgencyById('line-1');
    expect(shared).not.toBeNull();
    const mappedImpl = shared!.steps!.find((step) => step.id === 'impl');
    const mappedGate = shared!.steps!.find((step) => step.id === 'gate');
    expect(mappedImpl?.returnStepId).toBeNull();
    expect(mappedImpl?.stationConfig).toBeNull();
    expect(mappedGate?.returnStepId).toBe('impl');
    expect(mappedGate?.allowedNextStepIds).toEqual(['final']);
    expect(mappedGate?.stationConfig).toEqual({
      onMaxRetriesExceeded: 'fail',
      preCheck: { command: 'bun test', timeoutMs: 30_000 },
    });

    // Verify end-to-end traversal uses the preserved returnStepId on rejection and advances on approval
    const stepPrep = new StepPreparationService();
    const executableSteps = stepPrep.prepareExecutableSteps(shared!.steps as ExecutableAgencyStep[]);
    const calls: Array<{ stepId: string; input: string }> = [];
    const outputs: Record<string, Array<{ output: string; sendTasks?: Array<{ instruction: string; targetStepId: string }> }>> = {
      impl: [
        { output: 'v1 implementation', sendTasks: [{ instruction: 'v1 implementation', targetStepId: 'gate' }] },
        { output: 'v2 implementation with fix', sendTasks: [{ instruction: 'v2 implementation with fix', targetStepId: 'gate' }] },
      ],
      gate: [{ output: '{"status":"changes_required","feedback":"Fix missing edge case"}' }, { output: '{"status":"approved","feedback":"All checks pass"}' }],
    };

    const abortRegistry = { isTimedOut: () => false, refreshTimeout: () => {} };
    const publisher = new TaskProgressPublisher({ publishTask: () => {}, publish: () => {} } as any, eventMapper);
    const traversal = new TaskStepTraversalService(
      {
        generateStepMessage: async (input: { stepId: string; input: string }) => {
          calls.push(input);
          const next = outputs[input.stepId]?.shift();
          if (!next) throw new Error(`No mocked output for step ${input.stepId}`);
          return {
            messageId: `msg-${calls.length}`,
            output: next.output,
            sendTasks: next.sendTasks,
            usage: { tokensIn: 1, tokensOut: 1, costUsd: 0 },
          };
        },
      } as any,
      adapter,
      new TaskCancellationHandler(logger, abortRegistry as any),
      publisher,
      stepPrep,
      new StepStateManager(publisher, abortRegistry as any),
      new QualityGateEvaluator(),
      {
        ensureTerminalSteps: async () => {},
        resolveFinalStepId: (steps: ExecutableAgencyStep[]) => steps.find((step) => step.stepKind === 'final')?.id ?? null,
        resolveFailStepId: (steps: ExecutableAgencyStep[]) => steps.find((step) => step.stepKind === 'fail')?.id ?? null,
      } as any,
      logger,
    );

    const runtime: ExecutionRuntime = {
      task: { id: 'task-1', type: 'agency', agencyId: 'line-1', status: 'running', input: 'build feature' } as any,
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

    const result = await traversal.executeStepSequence(runtime, executableSteps, 'build feature', {
      finalStepId: 'final',
      failStepId: 'fail',
      initialStepId: 'impl',
    });

    expect(result.bypasses).toHaveLength(0);
    expect(result.taskOutcome?.label).toBe('concluído');
    expect(calls.map((call) => call.stepId)).toEqual(['impl', 'gate', 'impl', 'gate']);
    expect(calls[2].input).toContain('Fix missing edge case');
  });

  it('preserves continuousLoop on SharedAgency returned by queryAgencyById', async () => {
    const adapter = new AgencyAdapter(logger, {
      execute: async () => ({
        id: 'line-loop',
        name: 'engine-autotune',
        description: 'Continuous optimization loop',
        outputPath: null,
        outputFormat: null,
        parentAgencyId: null,
        entryStepId: 'plan',
        cloudEnabled: false,
        continuousLoop: true,
        steps: [],
      }),
    } as any);

    const shared = await adapter.queryAgencyById('line-loop');
    expect(shared?.continuousLoop).toBe(true);
  });
});
