import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { StepEntity } from '../entities/step.entity';
import { StepRepository } from '../repositories/step.repository';

@Injectable()
export class QueryStepsUseCase {
  constructor(
    @InjectPinoLogger(QueryStepsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
  ) {}

  async execute(options: { limit?: number; offset?: number } = {}): Promise<{ data: StepEntity[]; total: number }> {
    this.logger.debug(`input=${JSON.stringify(options)}`);
    try {
      const result = await this.stepRepository.findAll(options);
      this.logger.debug(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
