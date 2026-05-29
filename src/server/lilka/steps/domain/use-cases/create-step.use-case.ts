import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import type { StepEntity } from '../entities/step.entity';
import { type StepCreateData, StepRepository } from '../repositories/step.repository';
import { QualityGateValidator } from '../validators/quality-gate.validator';

@Injectable()
export class CreateStepUseCase {
  constructor(
    @InjectPinoLogger(CreateStepUseCase.name)
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,

    private readonly qualityGateValidator: QualityGateValidator,
  ) {}

  async execute(data: StepCreateData): Promise<StepEntity> {
    this.logger.info(`input=${JSON.stringify({ name: data.name })}`);
    try {
      await this.qualityGateValidator.validateQualityGate(data);
      const result = await this.stepRepository.create(data);

      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
