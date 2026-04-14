import { Injectable, Logger } from '@nestjs/common';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class QueryAgenciesUseCase {
  private readonly logger = new Logger(QueryAgenciesUseCase.name);

  constructor(private readonly agencyRepository: AgencyRepository) {}

  async execute(): Promise<AgencyEntity[]> {
    this.logger.log('Fetching all agencies');
    const agencies = await this.agencyRepository.findAll();
    this.logger.log(`Fetched ${agencies.length} agencies`);
    return agencies;
  }
}
