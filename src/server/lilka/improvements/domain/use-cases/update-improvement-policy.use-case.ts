import { Injectable } from '@nestjs/common';
import * as cron from 'node-cron';
import { ImprovementPolicyMode } from '@/server/shared/enums/improvements/improvement-policy-mode.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ImprovementRepository } from '../repositories/improvement.repository';
import { ImprovementSchedulerService } from '../services/improvement-scheduler.service';

@Injectable()
export class UpdateImprovementPolicyUseCase {
  constructor(
    private readonly repository: ImprovementRepository,
    private readonly scheduler: ImprovementSchedulerService,
  ) {}

  async execute(input: {
    scopeType: MemoryScopeType;
    scopeId?: UUID | null;
    mode: ImprovementPolicyMode;
    inactivityTimeoutMinutes?: number | null;
    evaluationCronExpression?: string | null;
    evaluationEnabled?: boolean;
  }) {
    if (input.evaluationCronExpression && !cron.validate(input.evaluationCronExpression)) {
      throw new Error(`Invalid improvement evaluation cron expression: ${input.evaluationCronExpression}`);
    }
    const policy = await this.repository.upsertPolicy(input);
    if (policy.scopeType === MemoryScopeType.USER && !policy.scopeId) {
      this.scheduler.configureFromPolicy(policy);
    }
    return policy;
  }
}
