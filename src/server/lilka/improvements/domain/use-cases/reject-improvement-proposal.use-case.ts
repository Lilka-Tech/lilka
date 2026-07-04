import { BadRequestException, Injectable } from '@nestjs/common';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import type { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';
import { ImprovementProposalRepository } from '../repositories/improvement-proposal.repository';
import { QueryImprovementProposalByIdUseCase } from './query-improvement-proposal-by-id.use-case';

@Injectable()
export class RejectImprovementProposalUseCase {
  constructor(
    private readonly queryByIdUseCase: QueryImprovementProposalByIdUseCase,
    private readonly repository: ImprovementProposalRepository,
  ) {}

  async execute(id: string): Promise<ImprovementProposalEntity> {
    const proposal = await this.queryByIdUseCase.execute(id);
    if (proposal.status !== ImprovementProposalStatus.PENDING) {
      throw new BadRequestException(`Proposal ${id} is already ${proposal.status}`);
    }
    return this.repository.updateStatus(id, ImprovementProposalStatus.REJECTED);
  }
}
