import { describe, expect, it } from 'bun:test';
import { resolveExecutionCheckpoint } from '@/server/lilka/tasks/domain/services/task-execution-checkpoint.service';
import type { ExecutableAgencyStep } from '@/server/lilka/tasks/domain/use-cases/types';

const steps: ExecutableAgencyStep[] = [
  { id: 'plan', name: 'Plan', order: 0, stepKind: 'normal', agent: { id: 'a1' }, allowedNextStepIds: ['exec'] } as ExecutableAgencyStep,
  { id: 'exec', name: 'Execute', order: 1, stepKind: 'normal', agent: { id: 'a2' }, allowedNextStepIds: ['review'] } as ExecutableAgencyStep,
  { id: 'review', name: 'Review', order: 2, stepKind: 'normal', agent: { id: 'a3' }, allowedNextStepIds: [] } as ExecutableAgencyStep,
  { id: 'final', name: 'Finalizado', order: 99, stepKind: 'final', allowedNextStepIds: [] } as ExecutableAgencyStep,
];

describe('resolveExecutionCheckpoint', () => {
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
