import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import type { StepEntity } from '../entities/step.entity';
import { type StepCreateData, StepRepository } from '../repositories/step.repository';
import { QualityGateValidator } from '../validators/quality-gate.validator';
import { StepReferenceValidator } from '../validators/step-reference.validator';

@Injectable()
export class CreateStepUseCase {
  constructor(
    @InjectPinoLogger(CreateStepUseCase.name)
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,

    private readonly qualityGateValidator: QualityGateValidator,
    private readonly stepReferenceValidator: StepReferenceValidator,
  ) {}

  async execute(data: StepCreateData): Promise<StepEntity> {
    this.logger.info(`input=${JSON.stringify({ name: data.name })}`);
    try {
      const validatedData = await this.stepReferenceValidator.validateCreate(data);
      await this.qualityGateValidator.validateQualityGate(validatedData);
      const result = await this.stepRepository.create(validatedData);

      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
