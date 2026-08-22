import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { StepEntity } from '../entities/step.entity';
import { StepRepository } from '../repositories/step.repository';

@Injectable()
export class QueryStepByIdUseCase {
  constructor(
    @InjectPinoLogger(QueryStepByIdUseCase.name)
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
  ) {}

  async execute(id: string): Promise<StepEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ id })}`);
    try {
      const step = await this.stepRepository.findById(id);
      this.logger.debug(`completed`);
      return step;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
