import { describe, expect, it } from 'bun:test';

describe('task-detail helpers', () => {
  it('returns sorted root steps and derives status from completed and live state', async () => {
    const { getRootSteps, getTaskStepStatus } = await import(
      '@/client/lilka/features/cowork/components/organisms/AgencyDetail/KanbanBoard/task-detail.helpers.js'
    );

    const steps = [
      { id: 'child', name: 'Child', order: 0, parentId: 'root-1' },
      { id: 'root-2', name: 'Second', order: 1 },
      { id: 'root-1', name: 'First', order: 0 },
    ];

    const rootSteps = getRootSteps(steps);

    expect(rootSteps.map((step: any) => step.id)).toEqual(['root-1', 'root-2']);
    expect(getTaskStepStatus('root-1', rootSteps, steps, ['root-1'], new Map(), 'running')).toBe(
      'completed',
    );
    expect(
      getTaskStepStatus(
        'root-2',
        rootSteps,
        steps,
        ['root-1'],
        new Map([['root-2', {} as any]]),
        'running',
      ),
    ).toBe('running');
  });

  it('keeps a parallel parent as the active running step instead of advancing by child completions', async () => {
    const { getRootSteps, getTaskStepStatus } = await import(
      '@/client/lilka/features/cowork/components/organisms/AgencyDetail/KanbanBoard/task-detail.helpers.js'
    );

    const steps = [
      { id: 'root-1', name: 'First', order: 0 },
      { id: 'parallel-parent', name: 'Parallel', order: 1 },
      { id: 'parallel-a', name: 'Parallel A', order: 0, parentId: 'parallel-parent' },
      { id: 'parallel-b', name: 'Parallel B', order: 1, parentId: 'parallel-parent' },
      { id: 'root-3', name: 'Third', order: 2 },
    ];

    const rootSteps = getRootSteps(steps);
    const completedIds = ['root-1', 'parallel-a'];

    expect(
      getTaskStepStatus('parallel-parent', rootSteps, steps, completedIds, new Map(), 'running'),
    ).toBe('running');
    expect(getTaskStepStatus('root-3', rootSteps, steps, completedIds, new Map(), 'running')).toBe(
      'pending',
    );
  });

  it('marks the last step as completed when the task is completed and its execution exists', async () => {
    const { getRootSteps, getTaskStepStatus } = await import(
      '@/client/lilka/features/cowork/components/organisms/AgencyDetail/KanbanBoard/task-detail.helpers.js'
    );

    const steps = [
      { id: 'root-1', name: 'First', order: 0 },
      { id: 'root-2', name: 'Last', order: 1 },
    ];

    const rootSteps = getRootSteps(steps);

    expect(
      getTaskStepStatus('root-2', rootSteps, steps, ['root-1'], new Map(), 'completed', [
        { step: { id: 'root-2' }, output: 'done' },
      ]),
    ).toBe('completed');
  });

  it('filters out Entrypoint and Output from executable steps', async () => {
    const { getExecutableSteps } = await import(
      '@/client/lilka/features/cowork/components/organisms/AgencyDetail/KanbanBoard/task-detail.helpers.js'
    );

    const steps = [
      { id: 'entry', name: 'Entrypoint', order: 0 },
      { id: 'step-1', name: 'Analyze', order: 1, agentId: 'agent-1' },
      { id: 'step-2', name: 'Process', order: 2 },
      { id: 'out', name: 'Output', order: 3 },
      { id: 'child', name: 'Child', order: 0, parentId: 'step-2' },
    ];

    const executable = getExecutableSteps(steps);

    // step-1 has an agent, step-2 has parallel children — both executable
    // entry/out are filtered by name, step-2 with no agent/children would be filtered
    expect(executable.map((s: any) => s.id)).toEqual(['step-1', 'step-2']);
  });

  it('finds execution records by step id', async () => {
    const { findStepExecution } = await import(
      '@/client/lilka/features/cowork/components/organisms/AgencyDetail/KanbanBoard/task-detail.helpers.js'
    );

    const executions = [
      { step: { id: 'step-1' }, output: 'one' },
      { step: { id: 'step-2' }, output: 'two' },
    ];

    expect(findStepExecution(executions, 'step-2')?.output).toBe('two');
    expect(findStepExecution(executions, 'missing')).toBeUndefined();
  });

  it('detects whether a step still has live trace data to render', async () => {
    const { hasStepLiveTrace } = await import(
      '@/client/lilka/features/cowork/components/organisms/AgencyDetail/KanbanBoard/task-detail.helpers.js'
    );

    expect(hasStepLiveTrace(undefined)).toBe(false);
    expect(hasStepLiveTrace({ text: '', reasoning: '', toolCalls: [] })).toBe(false);
    expect(hasStepLiveTrace({ text: 'partial', reasoning: '', toolCalls: [] })).toBe(true);
    expect(hasStepLiveTrace({ text: '', reasoning: 'thinking', toolCalls: [] })).toBe(true);
    expect(
      hasStepLiveTrace({ text: '', reasoning: '', toolCalls: [{ toolName: 'read_file' }] }),
    ).toBe(true);
  });
});
