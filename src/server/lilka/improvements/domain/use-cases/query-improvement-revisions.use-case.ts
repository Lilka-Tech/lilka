import { Injectable } from '@nestjs/common';
import { ImprovementRepository } from '../repositories/improvement.repository';

@Injectable()
export class QueryImprovementRevisionsUseCase {
  constructor(private readonly repository: ImprovementRepository) {}

  execute(input?: Parameters<ImprovementRepository['queryRevisions']>[0]) {
    return this.repository.queryRevisions(input);
  }
}
