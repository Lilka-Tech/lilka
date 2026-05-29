import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import type { StepEntity } from '../entities/step.entity';
import { StepRepository, type StepUpdateData } from '../repositories/step.repository';
import { QualityGateValidator } from '../validators/quality-gate.validator';

@Injectable()
export class UpdateStepUseCase {
  constructor(
    @InjectPinoLogger(UpdateStepUseCase.name)
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,

    private readonly qualityGateValidator: QualityGateValidator,
  ) {}

  async execute(data: StepUpdateData): Promise<StepEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id: data.id })}`);
    try {
      await this.qualityGateValidator.validateQualityGate(data);
      if (data.order !== undefined) {
        await this.qualityGateValidator.validateReorderDoesNotBreakQualityGates(data.id, data.order);
      }
      const result = await this.stepRepository.update(data);

      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
