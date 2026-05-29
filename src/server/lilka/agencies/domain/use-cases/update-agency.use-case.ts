import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyVersionContract } from '../contracts/agency-version.contract';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class UpdateAgencyUseCase {
  constructor(
    @InjectPinoLogger(UpdateAgencyUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
    private readonly agencyVersionContract: AgencyVersionContract,
  ) {}

  async execute(id: UUID, data: DeepPartial<AgencyEntity>): Promise<AgencyEntity> {
    this.logger.info(`Updating agency with id ${id} and data ${JSON.stringify(data)}`);

    const agency = await this.agencyRepository.update(id, data);

    await this.agencyVersionContract.updateVersion(agency);

    this.logger.info(`Agency with id ${id} updated`);

    return agency;
  }
}
