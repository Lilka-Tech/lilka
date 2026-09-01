import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';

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
    private readonly agencyRepository: AgencyRepository,
  ) {}

  async execute(data: StepCreateData): Promise<StepEntity> {
    this.logger.debug(`input=${JSON.stringify({ name: data.name })}`);
    try {
      const validatedData = await this.stepReferenceValidator.validateCreate(data);
      const result = await this.stepRepository.create(validatedData);
      if (!result.parentId && result.stepKind !== 'final' && result.stepKind !== 'fail') {
        const agency = await this.agencyRepository.findById(result.agencyId);
        if (!agency.entryStepId) await this.agencyRepository.update(result.agencyId, { entryStepId: result.id });
      }
      this.logger.debug(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
