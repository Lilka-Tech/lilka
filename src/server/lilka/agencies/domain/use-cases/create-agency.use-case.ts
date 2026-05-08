import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';
import { DeepPartial } from 'typeorm';
import { AgencyVersionContract } from '../contracts/agency-version.contract';

@Injectable()
export class CreateAgencyUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
    private readonly agencyVersionContract: AgencyVersionContract,
  ) {}

  async execute(data: DeepPartial<AgencyEntity>): Promise<AgencyEntity> {
    this.logger.info(`Creating agency with data ${JSON.stringify(data)}`);

    const saved = await this.agencyRepository.create(data);

    await this.agencyVersionContract.createVersion(saved);

    this.logger.info(`Agency with id ${saved.id} created`);

    return saved;
  }
}
