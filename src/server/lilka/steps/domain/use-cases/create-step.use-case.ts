import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

import type { StepEntity } from '../entities/step.entity';
import { StepCreateData, StepRepository } from '../repositories/step.repository';
import { StepReferenceValidator } from '../validators/step-reference.validator';

@Injectable()
export class CreateStepUseCase {
  constructor(
    @InjectPinoLogger(CreateStepUseCase.name)
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
    private readonly stepReferenceValidator: StepReferenceValidator,
    private readonly agencyRepository: AgencyRepository,
    @Optional() @InjectDataSource() private readonly database?: DataSource,
  ) {}

  async execute(data: StepCreateData): Promise<StepEntity> {
    return this.database ? serializeDataSourceWrite(this.database, () => this.executeCoordinated(data)) : this.executeCoordinated(data);
  }

  private async executeCoordinated(data: StepCreateData): Promise<StepEntity> {
    this.logger.debug(`input=${JSON.stringify({ name: data.name })}`);
    try {
      const validatedData = await this.stepReferenceValidator.validateCreate(data);
      const result = await this.stepRepository.create(validatedData);
      if (!result.parentId && result.stepKind !== 'final' && result.stepKind !== 'fail') {
        const agency = await this.agencyRepository.findById(result.agencyId);
        if (!agency.entryStepId)
          await this.agencyRepository.update(result.agencyId, {
            entryStepId: result.id,
          });
      }
      this.logger.debug(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
