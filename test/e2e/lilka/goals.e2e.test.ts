import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { ChangeGoalStatusUseCase } from '@/server/lilka/goals/domain/use-cases/change-goal-status.use-case';
import { CreateGoalUseCase } from '@/server/lilka/goals/domain/use-cases/create-goal.use-case';
import { QueryGoalByIdUseCase } from '@/server/lilka/goals/domain/use-cases/query-goal-by-id.use-case';
import { QueryGoalsUseCase } from '@/server/lilka/goals/domain/use-cases/query-goals.use-case';
import { createE2EApp, e2eModules } from './setup';

// Validates the backend that the chat/cowork "Nova meta" (goal) form drives:
// creating agent- and agency-executor goals, querying them, and changing status.
// Goals are created paused (autoStart: false) so the test never triggers the
// GoalRunner AI loop; that loop is covered by GoalRunnerService unit tests.

let app: any;
let createGoal: CreateGoalUseCase;
let queryGoals: QueryGoalsUseCase;
let queryGoalById: QueryGoalByIdUseCase;
let changeGoalStatus: ChangeGoalStatusUseCase;
let agentId: string;
let agencyId: string;

beforeAll(async () => {
  ({ app } = await createE2EApp([
    e2eModules.goals,
    e2eModules.tasks,
    e2eModules.agencies,
    e2eModules.agents,
    e2eModules.providers,
    e2eModules.models,
    e2eModules.steps,
    e2eModules.tools,
    e2eModules.triggers,
  ]));
  createGoal = app.get(CreateGoalUseCase);
  queryGoals = app.get(QueryGoalsUseCase);
  queryGoalById = app.get(QueryGoalByIdUseCase);
  changeGoalStatus = app.get(ChangeGoalStatusUseCase);

  const agent = await app.get(CreateAgentUseCase).execute({
    name: 'Goal Agent',
    description: 'Agent driven by a goal from chat',
    systemPrompt: 'Work towards the goal.',
  });
  agentId = agent.id;

  const agency = await app.get(CreateAgencyUseCase).execute({
    name: 'Goal Agency',
    description: 'Agency driven by a goal from chat',
    outputPath: '/tmp',
  } as any);
  agencyId = agency.id;
});

afterAll(async () => {
  await app.close();
});

describe('Goals E2E', () => {
  let agentGoalId: string;
  let agencyGoalId: string;

  it('creates an agent-executor goal (as the chat "Nova meta" form does)', async () => {
    const goal = await createGoal.execute({
      title: 'Ship the feature',
      objective: 'Implement and validate the feature end to end',
      successCriteria: 'All checks pass',
      maxIterations: 3,
      executorType: 'agent',
      agentId,
      autoStart: false,
    });

    expect(goal.id).toBeDefined();
    expect(goal.executorType).toBe('agent');
    expect(goal.agentId).toBe(agentId);
    expect(goal.agencyId).toBeNull();
    expect(goal.status).toBe('paused');
    agentGoalId = goal.id;
  });

  it('creates an agency-executor goal', async () => {
    const goal = await createGoal.execute({
      title: 'Run the pipeline daily',
      objective: 'Continuously improve the workspace',
      maxIterations: 2,
      executorType: 'agency',
      agencyId,
      autoStart: false,
    });

    expect(goal.executorType).toBe('agency');
    expect(goal.agencyId).toBe(agencyId);
    expect(goal.agentId).toBeNull();
    agencyGoalId = goal.id;
  });

  it('queries all goals and by id', async () => {
    const goals = await queryGoals.execute(undefined as never);
    expect(goals.some((goal) => goal.id === agentGoalId)).toBe(true);
    expect(goals.some((goal) => goal.id === agencyGoalId)).toBe(true);

    const found = await queryGoalById.execute(agentGoalId as any);
    expect(found).not.toBeNull();
    expect(found?.title).toBe('Ship the feature');
  });

  it('changes goal status (pause/cancel) without triggering execution', async () => {
    const cancelled = await changeGoalStatus.execute(agentGoalId as any, 'cancelled');
    expect(cancelled?.status).toBe('cancelled');
    expect(cancelled?.currentTaskId).toBeNull();
  });

  it('rejects an agent goal without an agentId', async () => {
    await expect(
      createGoal.execute({
        title: 'Invalid goal',
        objective: 'Missing executor target',
        maxIterations: 2,
        executorType: 'agent',
        autoStart: false,
      } as any),
    ).rejects.toThrow();
  });
});
