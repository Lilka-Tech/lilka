import { Injectable } from '@nestjs/common';
import { ImprovementRepository } from '../repositories/improvement.repository';

@Injectable()
export class QueryImprovementProposalsUseCase {
  constructor(private readonly repository: ImprovementRepository) {}

  async execute(input?: Parameters<ImprovementRepository['queryProposals']>[0]) {
    const proposals = await this.repository.queryProposals(input);
    return proposals.filter((proposal) => proposal.targetType !== 'memory');
  }
}
