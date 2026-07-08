import { BadRequestException, Injectable } from '@nestjs/common';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import type { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';
import { ImprovementProposalRepository } from '../repositories/improvement-proposal.repository';
import { type ImprovementApplyResult, ImprovementProposalApplierService } from '../services/improvement-proposal-applier.service';
import { QueryImprovementProposalByIdUseCase } from './query-improvement-proposal-by-id.use-case';

export type ApplyImprovementProposalResult = {
  proposal: ImprovementProposalEntity;
  applyResult: ImprovementApplyResult;
};

@Injectable()
export class ApplyImprovementProposalUseCase {
  constructor(
    private readonly queryByIdUseCase: QueryImprovementProposalByIdUseCase,
    private readonly repository: ImprovementProposalRepository,
    private readonly applier: ImprovementProposalApplierService,
  ) {}

  async execute(id: string): Promise<ApplyImprovementProposalResult> {
    const proposal = await this.queryByIdUseCase.execute(id);
    if (proposal.status !== ImprovementProposalStatus.PENDING) {
      throw new BadRequestException(`Proposal ${id} is already ${proposal.status}`);
    }

    const applyResult = await this.applier.apply(proposal);
    const updated = await this.repository.updateStatus(id, ImprovementProposalStatus.APPLIED);

    return { proposal: updated, applyResult };
  }
}
