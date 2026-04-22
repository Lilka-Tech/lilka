import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Between, IsNull, Repository } from 'typeorm';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import type { UserPlan } from '../entities/user-profile.entity';
import { PLAN_LIMITS } from '../types/plan-limits.type';
import { GetOrCreateUserProfileUseCase } from './get-or-create-user-profile.use-case';

export interface PlanQuotaResult {
  plan: UserPlan;
  limits: { executionsPerMonth: number; tokensPerMonth: number; costUsdPerMonth: number };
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
    @InjectRepository(TaskEntity)
    private readonly taskRepo: Repository<TaskEntity>,
  ) {}

  async execute(): Promise<PlanQuotaResult> {
    this.logger.info('input={}');
    const profile = await this.getOrCreateUserProfileUseCase.execute();
    const plan = profile.plan ?? 'free';
    const limits = PLAN_LIMITS[plan];

    const now = new Date();
    const periodStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1, 0, 0, 0, 0);

    const tasks = await this.taskRepo.find({
      where: [
        { createdAt: Between(periodStart, periodEnd), userProfileId: profile.id },
        { createdAt: Between(periodStart, periodEnd), userProfileId: IsNull() },
      ],
      select: ['id', 'tokensIn', 'tokensOut', 'costUsd', 'status'],
    });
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
