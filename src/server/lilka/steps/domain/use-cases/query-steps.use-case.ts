import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { StepEntity } from '../entities/step.entity';
import { StepRepository } from '../repositories/step.repository';

@Injectable()
export class QueryStepsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
  ) {
    this.logger.setContext(QueryStepsUseCase.name);
  }

  async execute(
    options: { limit?: number; offset?: number } = {},
  ): Promise<{ data: StepEntity[]; total: number }> {
    this.logger.info('Querying all steps');
    return this.stepRepository.findAll(options);
  }
}
