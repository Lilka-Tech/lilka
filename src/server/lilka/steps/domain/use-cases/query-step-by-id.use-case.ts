import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { StepEntity } from '../entities/step.entity';
import { StepRepository } from '../repositories/step.repository';

@Injectable()
export class QueryStepByIdUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
  ) {
    this.logger.setContext(QueryStepByIdUseCase.name);
  }

  async execute(id: string): Promise<StepEntity | null> {
    this.logger.info(`Querying step by id: ${id}`);
    return this.stepRepository.findById(id);
  }
}
