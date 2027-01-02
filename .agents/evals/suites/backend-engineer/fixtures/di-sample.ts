import { Injectable } from '@nestjs/common';
import type { EvalRunRepository } from './eval-run.repository';

@Injectable()
export class SampleEvalSummaryService {
  constructor(private readonly evalRunRepository: EvalRunRepository) {}

  async countRuns(): Promise<number> {
    return this.evalRunRepository.count();
  }
}
