import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgencyRepository } from '../repositories/agency.repository';
import { AgencyEntity } from '../entities/agency.entity';

@Injectable()
export class QueryAgenciesUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
  ) {}

  async execute(): Promise<AgencyEntity[]> {
    this.logger.info('Querying agencies');

    const agencies = await this.agencyRepository.findAll();

    this.logger.info(`Agencies found: ${agencies.length}`);

    return agencies;
  }
}
