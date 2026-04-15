import { Injectable } from '@nestjs/common';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class QueryAgenciesUseCase {
  constructor(private readonly logger: PinoLogger, private readonly agencyRepository: AgencyRepository) {
    this.logger.setContext(QueryAgenciesUseCase.name);}

  async execute(): Promise<AgencyEntity[]> {
    this.logger.info('Fetching all agencies');
    const agencies = await this.agencyRepository.findAll();
    this.logger.info(`Fetched ${agencies.length} agencies`);
    return agencies;
  }
}
