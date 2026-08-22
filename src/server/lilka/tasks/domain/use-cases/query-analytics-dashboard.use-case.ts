import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { MoreThanOrEqual, Repository } from 'typeorm';
import { UserProfileQueryContract } from '../contracts/user-profile-query.contract';
import { TaskEntity } from '../entities/task.entity';

export type AgentAnalyticsEntry = {
  agentId: string;
  agentName: string;
  executions: number;
  completedCount: number;
  failedCount: number;
  tokensTotal: number;
  avgDurationMs: number;
};

export type AnalyticsDashboard = {
  period: { days: number; since: string };
  global: { totalExecutions: number; totalTokens: number; avgDurationMs: number; successRate: number };
  agents: AgentAnalyticsEntry[];
};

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

    const agentMap = new Map<string, AgentAnalyticsEntry>();

    for (const task of tasks) {
      let agentId = task.agentId ?? null;
      let agentName = 'Unknown';

      if (!agentId && task.stepExecutions?.length) {
        const first = task.stepExecutions[0];
        agentId = first.agentId ?? null;
        agentName = first.agentName ?? 'Unknown';
      }

      if (!agentId) continue;

      let entry = agentMap.get(agentId);
      if (!entry) {
        entry = { agentId, agentName, executions: 0, completedCount: 0, failedCount: 0, tokensTotal: 0, avgDurationMs: 0 };
        agentMap.set(agentId, entry);
      }

      entry.executions++;
      if (task.status === 'completed') entry.completedCount++;
      if (task.status === 'failed') entry.failedCount++;
      entry.tokensTotal += (task.tokensIn ?? 0) + (task.tokensOut ?? 0);
      entry.avgDurationMs += task.durationMs ?? 0;

      if (agentName !== 'Unknown' && entry.agentName === 'Unknown') {
        entry.agentName = agentName;
      }
    }

    const agents = [...agentMap.values()].map((e) => ({
      ...e,
      avgDurationMs: e.executions > 0 ? Math.round(e.avgDurationMs / e.executions) : 0,
    }));

    const totalExecutions = agents.reduce((s, a) => s + a.executions, 0);
    const totalTokens = agents.reduce((s, a) => s + a.tokensTotal, 0);
    const totalDuration = agents.reduce((s, a) => s + a.avgDurationMs * a.executions, 0);
    const totalCompleted = agents.reduce((s, a) => s + a.completedCount, 0);

    this.logger.debug(`completed agents=${agents.length} totalExecutions=${totalExecutions}`);

    return {
      period: { days, since: since.toISOString() },
      global: {
        totalExecutions,
        totalTokens,
        avgDurationMs: totalExecutions > 0 ? Math.round(totalDuration / totalExecutions) : 0,
        successRate: totalExecutions > 0 ? totalCompleted / totalExecutions : 0,
      },
      agents,
    };
  }
}
