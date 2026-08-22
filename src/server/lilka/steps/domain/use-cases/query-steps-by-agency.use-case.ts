import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { StepEntity } from '../entities/step.entity';
import { StepRepository } from '../repositories/step.repository';
import { StepBoundaryService } from '../services/step-boundary.service';

@Injectable()
export class QueryStepsByAgencyUseCase {
  constructor(
    @InjectPinoLogger(QueryStepsByAgencyUseCase.name)
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
  ) {}

  async execute(agencyId: string): Promise<StepEntity[]> {
    this.logger.debug(`input=${JSON.stringify({ agencyId })}`);
    try {
      const steps = StepBoundaryService.filterBoundarySteps(await this.stepRepository.findByAgency(agencyId));
      this.logger.debug(`completed`);
      return steps;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
