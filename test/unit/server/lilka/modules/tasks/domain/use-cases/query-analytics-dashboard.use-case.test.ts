import { describe, expect, it } from 'bun:test';
import type { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { QueryAnalyticsDashboardUseCase } from '@/server/lilka/tasks/domain/use-cases/query-analytics-dashboard.use-case';

function createLoggerMock() {
  return { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as any;
}

function makeTask(overrides: Partial<TaskEntity>): TaskEntity {
  return {
    id: 'task-1',
    type: 'raw',
    status: 'completed',
    input: 'do work',
    useWorktree: false,
    tokensIn: 1_000,
    tokensOut: 500,
    durationMs: 2_000,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as TaskEntity;
}

describe('QueryAnalyticsDashboardUseCase', () => {
  it('preserves legacy metrics and computes real cost, rework efficacy, and step failure telemetry', async () => {
    let capturedWhere: Record<string, unknown> | undefined;
    const tasks: TaskEntity[] = [
      // Priced task with 1 quality-gate rework loop that ultimately completed -> rework converted!
      makeTask({
        id: 't1',
        agentId: 'agent-1',
        status: 'completed',
        tokensIn: 10_000,
        tokensOut: 2_000,
        costUsd: 0.12,
        costStatus: 'calculated',
        durationMs: 4_000,
        stepExecutions: [
          {
            stepId: 's1',
            stepName: 'Implementer',
            agentId: 'agent-1',
            agentName: 'Builder',
            input: 'x',
            status: 'completed',
            attempt: 1,
            validation: { status: 'changes_requested', feedback: 'fix edge case' },
          },
          {
            stepId: 's1',
            stepName: 'Implementer',
            agentId: 'agent-1',
            agentName: 'Builder',
            input: 'x',
            status: 'completed',
            attempt: 2,
            validation: { status: 'approved' },
          },
        ],
      }),
      // Local ($0) task with 1 rework loop that ended failed -> rework NOT converted + 1 failed step
      makeTask({
        id: 't2',
        agentId: 'agent-1',
        status: 'failed',
        tokensIn: 5_000,
        tokensOut: 1_000,
        costUsd: 0,
        costStatus: 'local',
        durationMs: 6_000,
        stepExecutions: [
          {
            stepId: 's1',
            stepName: 'Implementer',
            agentId: 'agent-1',
            agentName: 'Builder',
            input: 'y',
            status: 'failed',
            attempt: 1,
            validation: { status: 'changes_requested' },
          },
          {
            stepId: 's1',
            stepName: 'Implementer',
            agentId: 'agent-1',
            agentName: 'Builder',
            input: 'y',
            status: 'failed',
            attempt: 2,
          },
        ],
      }),
      // Task attributed via stepExecutions[0] with unavailable cost and no rework
      makeTask({
        id: 't3',
        agentId: null,
        status: 'completed',
        tokensIn: 3_000,
        tokensOut: 1_000,
        costUsd: null,
        costStatus: 'unavailable',
        durationMs: 2_000,
        stepExecutions: [
          {
            stepId: 's2',
            stepName: 'Reviewer',
            agentId: 'agent-2',
            agentName: 'Auditor',
            input: 'z',
            status: 'completed',
            attempt: 1,
          },
        ],
      }),
      // Task without any agentId should be ignored (legacy behavior preserved)
      makeTask({
        id: 't4',
        agentId: null,
        stepExecutions: null,
      }),
    ];

    const useCase = new QueryAnalyticsDashboardUseCase(
      createLoggerMock(),
      {
        find: async (opts: { where: Record<string, unknown> }) => {
          capturedWhere = opts.where;
          return tasks;
        },
      } as any,
      { findCurrentProfileId: async () => 'profile-1' } as any,
    );

    const dashboard = await useCase.execute(14);
    expect(capturedWhere?.userProfileId).toBe('profile-1');
    expect(dashboard.period.days).toBe(14);

    // Global totals
    expect(dashboard.global).toMatchObject({
      totalExecutions: 3,
      totalTokens: 22_000,
      totalTokensIn: 18_000,
      totalTokensOut: 4_000,
      avgDurationMs: 4_000,
      pricedExecutions: 1,
      localExecutions: 1,
      unpricedExecutions: 1,
      totalCostUsd: 0.12,
      avgCostUsd: 0.06,
      reworkCount: 2,
      reworkTasksCount: 2,
      reworkEfficacyRate: 0.5,
      stepExecutionsTotal: 5,
      failedStepExecutions: 2,
      stepFailureRate: 0.4,
    });
    expect(dashboard.global.successRate).toBeCloseTo(2 / 3, 6);

    const builder = dashboard.agents.find((a) => a.agentId === 'agent-1');
    expect(builder).toMatchObject({
      agentId: 'agent-1',
      agentName: 'Builder',
      executions: 2,
      completedCount: 1,
      failedCount: 1,
      tokensTotal: 18_000,
      tokensInTotal: 15_000,
      tokensOutTotal: 3_000,
      avgDurationMs: 5_000,
      totalCostUsd: 0.12,
      avgCostUsd: 0.06,
      pricedExecutions: 1,
      localExecutions: 1,
      unpricedExecutions: 0,
      reworkCount: 2,
      reworkTasksCount: 2,
      reworkEfficacyRate: 0.5,
      stepExecutionsTotal: 4,
      failedStepExecutions: 2,
      stepFailureRate: 0.5,
    });

    const auditor = dashboard.agents.find((a) => a.agentId === 'agent-2');
    expect(auditor).toMatchObject({
      agentId: 'agent-2',
      agentName: 'Auditor',
      executions: 1,
      completedCount: 1,
      failedCount: 0,
      totalCostUsd: null,
      avgCostUsd: null,
      unpricedExecutions: 1,
      reworkCount: 0,
      reworkTasksCount: 0,
      reworkEfficacyRate: null,
      stepExecutionsTotal: 1,
      failedStepExecutions: 0,
      stepFailureRate: 0,
    });
  });

  it('returns null (not fake zeros) for cost, rework efficacy, and step failure rate when underlying telemetry is absent', async () => {
    const tasks: TaskEntity[] = [
      makeTask({
        id: 'legacy-1',
        agentId: 'agent-legacy',
        status: 'completed',
        tokensIn: 500,
        tokensOut: 250,
        costUsd: null,
        costStatus: null,
        durationMs: 1_000,
        stepExecutions: null,
      }),
    ];

    const useCase = new QueryAnalyticsDashboardUseCase(
      createLoggerMock(),
      { find: async () => tasks } as any,
      { findCurrentProfileId: async () => null } as any,
    );

    const dashboard = await useCase.execute(7);
    expect(dashboard.global.totalCostUsd).toBeNull();
    expect(dashboard.global.avgCostUsd).toBeNull();
    expect(dashboard.global.reworkEfficacyRate).toBeNull();
    expect(dashboard.global.stepFailureRate).toBeNull();
    expect(dashboard.global.unpricedExecutions).toBe(1);
    expect(dashboard.agents[0]?.totalCostUsd).toBeNull();
    expect(dashboard.agents[0]?.reworkEfficacyRate).toBeNull();
    expect(dashboard.agents[0]?.stepFailureRate).toBeNull();
  });
});
