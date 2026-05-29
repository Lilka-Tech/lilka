import { Injectable } from '@nestjs/common';
import { ImprovementRepository } from '../repositories/improvement.repository';

@Injectable()
export class QueryImprovementProposalsUseCase {
  constructor(private readonly repository: ImprovementRepository) {}

  execute(input?: Parameters<ImprovementRepository['queryProposals']>[0]) {
    return this.repository.queryProposals(input);
  }
}
