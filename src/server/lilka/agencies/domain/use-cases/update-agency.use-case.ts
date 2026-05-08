import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';
import { UUID } from 'node:crypto';
import { DeepPartial } from 'typeorm';
import { AgencyVersionContract } from '../contracts/agency-version.contract';

@Injectable()
export class UpdateAgencyUseCase {
  constructor(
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
