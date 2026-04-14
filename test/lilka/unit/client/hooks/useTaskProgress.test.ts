import { describe, expect, it } from 'bun:test';

describe('useTaskProgress helpers', () => {
  it('creates the specific step when a chunk arrives with stepId but without prior step-start', async () => {
    const { getOrCreateTargetStep } = await import(
      '@/client/lilka/features/cowork/hooks/useTaskProgress.js'
    );

    const steps = new Map();
    steps.set('parallel-a', {
      stepId: 'parallel-a',
      stepName: 'Parallel A',
      text: 'existing',
      reasoning: '',
      toolCalls: [],
      status: 'running',
    });

    const target = getOrCreateTargetStep(steps, {
      taskId: 'task-1',
      stepId: 'parallel-b',
      stepName: 'Parallel B',
      type: 'text-delta',
      text: 'hello',
    });

    expect(target.stepId).toBe('parallel-b');
    expect(target.stepName).toBe('Parallel B');
    expect(steps.get('parallel-b')).toEqual({
      stepId: 'parallel-b',
      stepName: 'Parallel B',
      text: '',
      reasoning: '',
      toolCalls: [],
      status: 'running',
    });
  });
});
