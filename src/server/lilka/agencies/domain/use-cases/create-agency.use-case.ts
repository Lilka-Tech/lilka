import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { AgencyFinalStepService } from '@/server/lilka/steps/domain/services/agency-final-step.service';
import { AgencyVersionContract } from '../contracts/agency-version.contract';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class CreateAgencyUseCase {
  constructor(
    @InjectPinoLogger(CreateAgencyUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
    private readonly agencyVersionContract: AgencyVersionContract,
    private readonly agencyFinalStepService: AgencyFinalStepService,
  ) {}

  async execute(data: DeepPartial<AgencyEntity>): Promise<AgencyEntity> {
    this.logger.info(`Creating agency with data ${JSON.stringify(data)}`);

    const saved = await this.agencyRepository.create(data);

    await this.agencyVersionContract.createVersion(saved);
    await this.agencyFinalStepService.ensureFinalStep(saved.id);

    this.logger.info(`Agency with id ${saved.id} created`);

    return saved;
  }
}
