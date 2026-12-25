import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { MoreThanOrEqual, Repository } from 'typeorm';
import { UserProfileQueryContract } from '../contracts/user-profile-query.contract';
import { TaskEntity } from '../entities/task.entity';
import type { StepExecutionRecord } from '../types/task.types';

export type AgentAnalyticsEntry = {
  agentId: string;
  agentName: string;
  executions: number;
  completedCount: number;
  failedCount: number;
  tokensTotal: number;
  tokensInTotal: number;
  tokensOutTotal: number;
  avgDurationMs: number;
  totalCostUsd: number | null;
  avgCostUsd: number | null;
  pricedExecutions: number;
  localExecutions: number;
  unpricedExecutions: number;
  reworkCount: number;
  reworkTasksCount: number;
  reworkEfficacyRate: number | null;
  stepExecutionsTotal: number;
  failedStepExecutions: number;
  stepFailureRate: number | null;
};

export type AnalyticsDashboard = {
  period: { days: number; since: string };
  global: {
    totalExecutions: number;
    totalTokens: number;
    totalTokensIn: number;
    totalTokensOut: number;
    avgDurationMs: number;
    successRate: number;
    totalCostUsd: number | null;
    avgCostUsd: number | null;
    pricedExecutions: number;
    localExecutions: number;
    unpricedExecutions: number;
    reworkCount: number;
    reworkTasksCount: number;
    reworkEfficacyRate: number | null;
    stepExecutionsTotal: number;
    failedStepExecutions: number;
    stepFailureRate: number | null;
  };
  agents: AgentAnalyticsEntry[];
};

interface AgentAccumulator {
  agentId: string;
  agentName: string;
  executions: number;
  completedCount: number;
  failedCount: number;
  tokensInTotal: number;
  tokensOutTotal: number;
  durationSumMs: number;
  knownCostUsd: number;
  pricedExecutions: number;
  localExecutions: number;
  unpricedExecutions: number;
  reworkCount: number;
  reworkTasksCount: number;
  reworkResolvedCount: number;
  stepExecutionsTotal: number;
  failedStepExecutions: number;
}

function roundMetric(value: number, digits = 6): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function resolveTaskAgent(task: TaskEntity): { agentId: string | null; agentName: string } {
  if (task.agentId) {
    const matchingStep = task.stepExecutions?.find((step) => step.agentId === task.agentId && step.agentName);
    return { agentId: task.agentId, agentName: matchingStep?.agentName ?? 'Unknown' };
  }
  if (task.stepExecutions?.length) {
    const first = task.stepExecutions[0];
    return { agentId: first.agentId ?? null, agentName: first.agentName ?? 'Unknown' };
  }
  return { agentId: null, agentName: 'Unknown' };
}

function createAgentAccumulator(agentId: string, agentName: string): AgentAccumulator {
  return {
    agentId,
    agentName,
    executions: 0,
    completedCount: 0,
    failedCount: 0,
    tokensInTotal: 0,
    tokensOutTotal: 0,
    durationSumMs: 0,
    knownCostUsd: 0,
    pricedExecutions: 0,
    localExecutions: 0,
    unpricedExecutions: 0,
    reworkCount: 0,
    reworkTasksCount: 0,
    reworkResolvedCount: 0,
    stepExecutionsTotal: 0,
    failedStepExecutions: 0,
  };
}

function inspectStepExecutions(steps: readonly StepExecutionRecord[] | null | undefined): {
  reworkCount: number;
  stepExecutionsTotal: number;
  failedStepExecutions: number;
} {
  if (!steps || steps.length === 0) {
    return { reworkCount: 0, stepExecutionsTotal: 0, failedStepExecutions: 0 };
  }
  let changesRequestedCount = 0;
  let retryStepCount = 0;
  let failedStepExecutions = 0;

  for (const step of steps) {
    if (step.validation?.status === 'changes_requested') changesRequestedCount += 1;
    if ((step.attempt ?? 1) > 1) retryStepCount += 1;
    if (step.status === 'failed') failedStepExecutions += 1;
  }

  return {
    reworkCount: Math.max(changesRequestedCount, retryStepCount),
    stepExecutionsTotal: steps.length,
    failedStepExecutions,
  };
}

function accumulateTaskCost(acc: AgentAccumulator, task: TaskEntity): void {
  if (task.costStatus === 'local') {
    acc.localExecutions += 1;
    return;
  }
  if (task.costStatus === 'calculated' || (task.costStatus == null && typeof task.costUsd === 'number' && Number.isFinite(task.costUsd))) {
    acc.pricedExecutions += 1;
    acc.knownCostUsd += task.costUsd ?? 0;
    return;
  }
  acc.unpricedExecutions += 1;
}

function accumulateStepAndReworkStats(acc: AgentAccumulator, task: TaskEntity): void {
  const stepStats = inspectStepExecutions(task.stepExecutions);
  acc.stepExecutionsTotal += stepStats.stepExecutionsTotal;
  acc.failedStepExecutions += stepStats.failedStepExecutions;
  if (stepStats.reworkCount <= 0) return;
  acc.reworkCount += stepStats.reworkCount;
  acc.reworkTasksCount += 1;
  if (task.status === 'completed') acc.reworkResolvedCount += 1;
}

function accumulateTaskIntoAgent(acc: AgentAccumulator, task: TaskEntity, agentName: string): void {
  acc.executions += 1;
  if (task.status === 'completed') acc.completedCount += 1;
  if (task.status === 'failed') acc.failedCount += 1;
  acc.tokensInTotal += task.tokensIn ?? 0;
  acc.tokensOutTotal += task.tokensOut ?? 0;
  acc.durationSumMs += task.durationMs ?? 0;

  accumulateTaskCost(acc, task);
  accumulateStepAndReworkStats(acc, task);

  if (agentName !== 'Unknown' && acc.agentName === 'Unknown') {
    acc.agentName = agentName;
  }
}

function finalizeCostMetrics(
  knownCostUsd: number,
  pricedExecutions: number,
  localExecutions: number,
): { totalCostUsd: number | null; avgCostUsd: number | null } {
  const accountedExecutions = pricedExecutions + localExecutions;
  if (accountedExecutions === 0) {
    return { totalCostUsd: null, avgCostUsd: null };
  }
  const totalCostUsd = roundMetric(knownCostUsd, 6);
  return {
    totalCostUsd,
    avgCostUsd: roundMetric(totalCostUsd / accountedExecutions, 6),
  };
}

function finalizeAgentEntry(acc: AgentAccumulator): AgentAnalyticsEntry {
  const { totalCostUsd, avgCostUsd } = finalizeCostMetrics(acc.knownCostUsd, acc.pricedExecutions, acc.localExecutions);
  return {
    agentId: acc.agentId,
    agentName: acc.agentName,
    executions: acc.executions,
    completedCount: acc.completedCount,
    failedCount: acc.failedCount,
    tokensTotal: acc.tokensInTotal + acc.tokensOutTotal,
    tokensInTotal: acc.tokensInTotal,
    tokensOutTotal: acc.tokensOutTotal,
    avgDurationMs: acc.executions > 0 ? Math.round(acc.durationSumMs / acc.executions) : 0,
    totalCostUsd,
    avgCostUsd,
    pricedExecutions: acc.pricedExecutions,
    localExecutions: acc.localExecutions,
    unpricedExecutions: acc.unpricedExecutions,
    reworkCount: acc.reworkCount,
    reworkTasksCount: acc.reworkTasksCount,
    reworkEfficacyRate: acc.reworkTasksCount > 0 ? roundMetric(acc.reworkResolvedCount / acc.reworkTasksCount, 6) : null,
    stepExecutionsTotal: acc.stepExecutionsTotal,
    failedStepExecutions: acc.failedStepExecutions,
    stepFailureRate: acc.stepExecutionsTotal > 0 ? roundMetric(acc.failedStepExecutions / acc.stepExecutionsTotal, 6) : null,
  };
}

function buildGlobalSummary(accumulators: readonly AgentAccumulator[], agents: readonly AgentAnalyticsEntry[]): AnalyticsDashboard['global'] {
  const totalExecutions = agents.reduce((sum, a) => sum + a.executions, 0);
  const totalTokensIn = agents.reduce((sum, a) => sum + a.tokensInTotal, 0);
  const totalTokensOut = agents.reduce((sum, a) => sum + a.tokensOutTotal, 0);
  const totalDuration = agents.reduce((sum, a) => sum + a.avgDurationMs * a.executions, 0);
  const totalCompleted = agents.reduce((sum, a) => sum + a.completedCount, 0);
  const pricedExecutions = accumulators.reduce((sum, a) => sum + a.pricedExecutions, 0);
  const localExecutions = accumulators.reduce((sum, a) => sum + a.localExecutions, 0);
  const unpricedExecutions = accumulators.reduce((sum, a) => sum + a.unpricedExecutions, 0);
  const knownCostUsd = accumulators.reduce((sum, a) => sum + a.knownCostUsd, 0);
  const reworkCount = accumulators.reduce((sum, a) => sum + a.reworkCount, 0);
  const reworkTasksCount = accumulators.reduce((sum, a) => sum + a.reworkTasksCount, 0);
  const reworkResolvedCount = accumulators.reduce((sum, a) => sum + a.reworkResolvedCount, 0);
  const stepExecutionsTotal = accumulators.reduce((sum, a) => sum + a.stepExecutionsTotal, 0);
  const failedStepExecutions = accumulators.reduce((sum, a) => sum + a.failedStepExecutions, 0);
  const { totalCostUsd, avgCostUsd } = finalizeCostMetrics(knownCostUsd, pricedExecutions, localExecutions);

  return {
    totalExecutions,
    totalTokens: totalTokensIn + totalTokensOut,
    totalTokensIn,
    totalTokensOut,
    avgDurationMs: totalExecutions > 0 ? Math.round(totalDuration / totalExecutions) : 0,
    successRate: totalExecutions > 0 ? totalCompleted / totalExecutions : 0,
    totalCostUsd,
    avgCostUsd,
    pricedExecutions,
    localExecutions,
    unpricedExecutions,
    reworkCount,
    reworkTasksCount,
    reworkEfficacyRate: reworkTasksCount > 0 ? roundMetric(reworkResolvedCount / reworkTasksCount, 6) : null,
    stepExecutionsTotal,
    failedStepExecutions,
    stepFailureRate: stepExecutionsTotal > 0 ? roundMetric(failedStepExecutions / stepExecutionsTotal, 6) : null,
  };
}

@Injectable()
export class QueryAnalyticsDashboardUseCase {
  constructor(
    @InjectPinoLogger(QueryAnalyticsDashboardUseCase.name)
    private readonly logger: PinoLogger,
    @InjectRepository(TaskEntity)
    private readonly taskRepo: Repository<TaskEntity>,
    private readonly userProfileQuery: UserProfileQueryContract,
  ) {}

  async execute(days = 7): Promise<AnalyticsDashboard> {
    this.logger.debug(`input=${JSON.stringify({ days })}`);
    const since = new Date(Date.now() - Math.max(1, days) * 24 * 60 * 60 * 1000);
    const userProfileId = await this.userProfileQuery.findCurrentProfileId();

    const where: Record<string, unknown> = { createdAt: MoreThanOrEqual(since) };
    if (userProfileId) where.userProfileId = userProfileId;

    const tasks = await this.taskRepo.find({ where });
    const agentMap = new Map<string, AgentAccumulator>();

    for (const task of tasks) {
      const { agentId, agentName } = resolveTaskAgent(task);
      if (!agentId) continue;

      let acc = agentMap.get(agentId);
      if (!acc) {
        acc = createAgentAccumulator(agentId, agentName);
        agentMap.set(agentId, acc);
      }
      accumulateTaskIntoAgent(acc, task, agentName);
    }

    const accumulators = [...agentMap.values()];
    const agents = accumulators.map(finalizeAgentEntry);
    const global = buildGlobalSummary(accumulators, agents);

    this.logger.debug(`completed agents=${agents.length} totalExecutions=${global.totalExecutions}`);

    return {
      period: { days, since: since.toISOString() },
      global,
      agents,
    };
  }
}
