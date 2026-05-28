import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { UserPlan } from '@/server/shared/enums/auth/user-plan.enum';
import { TaskUsageQueryContract } from '../contracts/task-usage-query.contract';
import { GetOrCreateUserProfileUseCase } from './get-or-create-user-profile.use-case';

type PlanLimits = { executionsPerMonth: number; tokensPerMonth: number; costUsdPerMonth: number };

const PLAN_LIMITS: Record<UserPlan, PlanLimits> = {
  [UserPlan.FREE]: {
    executionsPerMonth: 50,
    tokensPerMonth: 100_000,
    costUsdPerMonth: 5,
  },
  [UserPlan.PRO]: {
    executionsPerMonth: 500,
    tokensPerMonth: 2_000_000,
    costUsdPerMonth: 50,
  },
  [UserPlan.TEAM]: {
    executionsPerMonth: 2000,
    tokensPerMonth: 10_000_000,
    costUsdPerMonth: 200,
  },
};

export interface PlanQuotaResult {
  plan: UserPlan;
  limits: PlanLimits;
  usage: { executions: number; tokensTotal: number; costUsdTotal: number };
  percentages: { executions: number; tokens: number; costUsd: number };
  periodStart: Date;
  periodEnd: Date;
}

/**
 * Aggregates this month's usage from TaskEntity (populated by
 * ExecuteTaskUseCase.updateExecutionMetrics) and compares against the
 * plan's limits. Filtra por TaskEntity.userProfileId do perfil corrente;
 * rows com userProfileId=null (legacy pré-scoping ou atalhos que não
 * passam pelo router) contam como do perfil corrente para manter
 * single-user local funcional. Multi-tenant futuro vai requerer backfill.
 */
@Injectable()
export class QueryPlanQuotaUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly getOrCreateUserProfileUseCase: GetOrCreateUserProfileUseCase,
    private readonly taskUsageQuery: TaskUsageQueryContract,
  ) {}

  async execute(): Promise<PlanQuotaResult> {
    this.logger.info('input={}');
    const profile = await this.getOrCreateUserProfileUseCase.execute();
    const plan = profile.plan ?? UserPlan.FREE;
    const limits = PLAN_LIMITS[plan];

    const now = new Date();
    const periodStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1, 0, 0, 0, 0);

    const tasks = await this.taskUsageQuery.findUsageInPeriod(profile.id, periodStart, periodEnd);
    const completed = tasks.filter((t) => t.status === 'completed');
    const tokensTotal = completed.reduce((sum, t) => sum + (t.tokensIn ?? 0) + (t.tokensOut ?? 0), 0);
    const costUsdTotal = completed.reduce((sum, t) => sum + (t.costUsd ?? 0), 0);
    const executions = completed.length;

    const result: PlanQuotaResult = {
      plan,
      limits,
      usage: { executions, tokensTotal, costUsdTotal },
      percentages: {
        executions: Math.min(100, Math.round((executions / limits.executionsPerMonth) * 100)),
        tokens: Math.min(100, Math.round((tokensTotal / limits.tokensPerMonth) * 100)),
        costUsd: Math.min(100, Math.round((costUsdTotal / limits.costUsdPerMonth) * 100)),
      },
      periodStart,
      periodEnd,
    };
    this.logger.info(`completed plan=${plan} executions=${executions}/${limits.executionsPerMonth}`);
    return result;
  }
}
