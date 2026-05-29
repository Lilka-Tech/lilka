import { Injectable } from '@nestjs/common';
import { ImprovementRepository } from '../repositories/improvement.repository';

@Injectable()
export class QueryImprovementPoliciesUseCase {
  constructor(private readonly repository: ImprovementRepository) {}

  execute(input?: Parameters<ImprovementRepository['queryPolicies']>[0]) {
    return this.repository.queryPolicies(input);
  }
}
