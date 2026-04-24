import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { StepEntity } from '../entities/step.entity';
import { StepRepository } from '../repositories/step.repository';
import { StepBoundaryService } from '../services/step-boundary.service';

@Injectable()
export class QueryStepsByAgencyUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
  ) {}

  async execute(agencyId: string): Promise<StepEntity[]> {
    this.logger.info(`input=${JSON.stringify({ agencyId })}`);
    try {
      const steps = StepBoundaryService.filterBoundarySteps(await this.stepRepository.findByAgency(agencyId));
      this.logger.info(`completed`);
      return steps;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
