import { describe, expect, it } from 'bun:test';
import { GoalOutputEvaluator } from '@/server/lilka/goals/domain/services/goal-output-evaluator.service';
import { GoalRunnerService } from '@/server/lilka/goals/domain/services/goal-runner.service';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function createGoal(overrides: Record<string, unknown> = {}) {
  return {
    id: 'goal-1',
    title: 'Goal',
    objective: 'Do the work',
    successCriteria: 'Done',
    stopConditions: null,
    maxIterations: 2,
    iterationCount: 0,
    status: 'active',
    executorType: 'agent',
    agentId: 'agent-1',
    agencyId: null,
    currentTaskId: null,
    lastTaskId: null,
    summary: null,
    lastDecisionReason: null,
    iterations: [],
    context: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as any;
}

function createService(goal: any, task: any | null = null) {
  const updates: any[] = [];
  const createdTasks: any[] = [];
  const goalRepo = {
    findById: async () => goal,
    findRunnable: async () => [goal],
    update: async (input: any) => {
      updates.push(input);
      Object.assign(goal, input);
      return goal;
    },
  };
  const createTask = {
    execute: async (input: any) => {
      createdTasks.push(input);
      return { id: `task-${createdTasks.length}`, status: TaskStatus.PENDING };
    },
  };
  const taskRepo = {
    findById: async () => task,
  };
  const goalEvents = {
    notifyUpdated: () => {},
    notifyCreated: () => {},
    notifyAdvanceNeeded: () => {},
    emit: () => {},
  };
  const service = new GoalRunnerService(
    goalRepo as any,
    createTask as any,
    taskRepo as any,
    new GoalOutputEvaluator(),
    goalEvents as any,
    createPinoLoggerMock() as any,
  );
  return { service, updates, createdTasks, goal };
}

describe('GoalRunnerService', () => {
  it('creates the first bounded agent task for an active goal', async () => {
    const { service, createdTasks, updates } = createService(createGoal());

    await service.advance('goal-1');

    expect(createdTasks).toHaveLength(1);
    expect(createdTasks[0].type).toBe(TaskType.AGENT);
    expect(createdTasks[0].agentId).toBe('agent-1');
    expect(createdTasks[0].input).toContain('Limite obrigatório de loops: 2');
    expect(updates.at(-1)).toMatchObject({ currentTaskId: 'task-1', iterationCount: 1 });
  });

  it('marks a goal completed when the current task reports complete', async () => {
    const goal = createGoal({
      iterationCount: 1,
      currentTaskId: 'task-1',
      iterations: [{ taskId: 'task-1', iteration: 1, status: 'created', createdAt: new Date().toISOString() }],
    });
    const task = { id: 'task-1', status: TaskStatus.COMPLETED, output: 'goal_status: complete\ngoal_summary: done' };
    const { service, updates } = createService(goal, task);

    await service.advance('goal-1');

    expect(updates.at(-1)).toMatchObject({ status: 'completed', currentTaskId: null, summary: 'done' });
    expect(updates.at(-1).iterations[0]).toMatchObject({ status: 'completed', decision: 'complete' });
  });

  it('fails instead of creating another task when the loop limit is reached', async () => {
    const goal = createGoal({
      maxIterations: 1,
      iterationCount: 1,
      currentTaskId: 'task-1',
      iterations: [{ taskId: 'task-1', iteration: 1, status: 'created', createdAt: new Date().toISOString() }],
    });
    const task = { id: 'task-1', status: TaskStatus.COMPLETED, output: 'goal_status: continue\ngoal_summary: still working' };
    const { service, updates, createdTasks } = createService(goal, task);

    await service.advance('goal-1');

    expect(createdTasks).toHaveLength(0);
    expect(updates.at(-1)).toMatchObject({ status: 'failed', currentTaskId: null });
    expect(updates.at(-1).lastDecisionReason).toContain('Loop limit reached');
  });
});
