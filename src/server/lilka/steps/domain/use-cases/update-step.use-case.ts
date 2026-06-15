import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import type { StepEntity } from '../entities/step.entity';
import { StepRepository, type StepUpdateData } from '../repositories/step.repository';
import { StepReferenceValidator } from '../validators/step-reference.validator';

@Injectable()
export class UpdateStepUseCase {
  constructor(
    @InjectPinoLogger(UpdateStepUseCase.name)
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
    private readonly stepReferenceValidator: StepReferenceValidator,
  ) {}

  async execute(data: StepUpdateData): Promise<StepEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id: data.id })}`);
    try {
      const validatedData = await this.stepReferenceValidator.validateUpdate(data);
      const result = await this.stepRepository.update(validatedData);

      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
