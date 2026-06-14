import { Injectable } from '@nestjs/common';
import { ImprovementPolicyMode } from '@/server/shared/enums/improvements/improvement-policy-mode.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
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
    targetType: ImprovementTargetType;
    mode: ImprovementPolicyMode;
    inactivityTimeoutMinutes?: number | null;
    evaluationEnabled?: boolean;
  }) {
    const policy = await this.repository.upsertPolicy(input);
    if (policy.scopeType === MemoryScopeType.USER && !policy.scopeId) {
      this.scheduler.configureFromPolicy(policy);
    }
    return policy;
  }
}
