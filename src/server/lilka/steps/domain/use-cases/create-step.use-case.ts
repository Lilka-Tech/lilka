import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import type { StepEntity } from '../entities/step.entity';
import { type StepCreateData, StepRepository } from '../repositories/step.repository';
import { StepReferenceValidator } from '../validators/step-reference.validator';

@Injectable()
export class CreateStepUseCase {
  constructor(
    @InjectPinoLogger(CreateStepUseCase.name)
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
    private readonly stepReferenceValidator: StepReferenceValidator,
  ) {}

  async execute(data: StepCreateData): Promise<StepEntity> {
    this.logger.debug(`input=${JSON.stringify({ name: data.name })}`);
    try {
      const validatedData = await this.stepReferenceValidator.validateCreate(data);
      const result = await this.stepRepository.create(validatedData);
      this.logger.debug(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
