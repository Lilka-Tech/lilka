import { BadRequestException, Injectable } from '@nestjs/common';
import { ImprovementPolicyMode } from '@/server/shared/enums/improvements/improvement-policy-mode.enum';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import type { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import type { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ImprovementRepository } from '../repositories/improvement.repository';
import { ImprovementApplicationService } from '../services/improvement-application.service';

export type CreateImprovementProposalInput = {
  scopeType: MemoryScopeType;
  scopeId?: UUID | null;
  targetType: ImprovementTargetType;
  targetId?: UUID | null;
  targetField?: string | null;
  title: string;
  rationale: string;
  proposedChange: Record<string, unknown>;
  signalId?: string | null;
  metadata?: Record<string, unknown> | null;
};

@Injectable()
export class CreateImprovementProposalUseCase {
  constructor(
    private readonly repository: ImprovementRepository,
    private readonly applicationService: ImprovementApplicationService,
  ) {}

  async execute(input: CreateImprovementProposalInput) {
    if (input.targetType === 'memory') {
      throw new BadRequestException('Memory changes must be handled by Memory Manager, not Improvement Manager');
    }
    const policy = await this.repository.resolvePolicy({ scopeType: input.scopeType, scopeId: input.scopeId ?? null });
    const proposal = await this.repository.createProposal({
      ...input,
      scopeId: input.scopeId ?? null,
      status: ImprovementProposalStatus.PENDING_REVIEW,
    });
    if (policy.mode === ImprovementPolicyMode.AUTO) return this.applicationService.apply(proposal, 'auto');
    return proposal;
  }
}
