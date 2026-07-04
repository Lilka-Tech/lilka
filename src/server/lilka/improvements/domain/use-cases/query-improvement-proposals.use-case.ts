import { Injectable } from '@nestjs/common';
import type { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import type { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';
import { ImprovementProposalRepository } from '../repositories/improvement-proposal.repository';

@Injectable()
export class QueryImprovementProposalsUseCase {
  constructor(private readonly repository: ImprovementProposalRepository) {}

  execute(opts?: { status?: ImprovementProposalStatus; limit?: number }): Promise<ImprovementProposalEntity[]> {
    return this.repository.findAll(opts);
  }
}
