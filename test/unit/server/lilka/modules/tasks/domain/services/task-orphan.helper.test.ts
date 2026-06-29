import { describe, expect, it } from 'bun:test';
import {
  canAutoResumeTaskAfterRestart,
  TASK_INTERRUPTED_BY_RESTART_MESSAGE,
  TASK_INTERRUPTED_NO_EXECUTOR_MESSAGE,
} from '@/server/lilka/tasks/domain/services/task-orphan.helper';

describe('task-orphan.helper', () => {
  it('allows auto-resume for running tasks without completed steps', () => {
    expect(canAutoResumeTaskAfterRestart({ stepExecutions: [], completedStepIds: [] })).toBe(true);
    expect(
      canAutoResumeTaskAfterRestart({
        completedStepIds: [],
        stepExecutions: [{ stepId: 's1', stepName: 'Draft', status: 'running', input: 'x' }],
      }),
    ).toBe(true);
  });

  it('blocks auto-resume once the task has completed steps', () => {
    expect(
      canAutoResumeTaskAfterRestart({
        completedStepIds: ['s1'],
        stepExecutions: [{ stepId: 's1', stepName: 'Draft', status: 'completed', input: 'x', output: 'done' }],
      }),
    ).toBe(false);
  });

  it('uses actionable restart copy', () => {
    expect(TASK_INTERRUPTED_BY_RESTART_MESSAGE).toContain('servidor reiniciou');
    expect(TASK_INTERRUPTED_NO_EXECUTOR_MESSAGE).toContain('processo ativo');
  });
});
