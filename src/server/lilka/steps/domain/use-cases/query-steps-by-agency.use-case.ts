import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { StepEntity } from '../entities/step.entity';
import { StepRepository } from '../repositories/step.repository';

@Injectable()
export class QueryStepsByAgencyUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
  ) {
    this.logger.setContext(QueryStepsByAgencyUseCase.name);
  }

  async execute(agencyId: string): Promise<StepEntity[]> {
    this.logger.info(`Querying steps for agency: ${agencyId}`);
    return this.stepRepository.findByAgency(agencyId);
  }
}
