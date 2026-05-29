import { Injectable } from '@nestjs/common';
import { ImprovementRepository } from '../repositories/improvement.repository';

@Injectable()
export class QueryImprovementSignalsUseCase {
  constructor(private readonly repository: ImprovementRepository) {}

  execute(input?: Parameters<ImprovementRepository['querySignals']>[0]) {
    return this.repository.querySignals(input);
  }
}
