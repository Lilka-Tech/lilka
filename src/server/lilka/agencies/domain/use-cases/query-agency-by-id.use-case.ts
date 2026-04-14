import { Injectable, Logger } from '@nestjs/common';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class QueryAgencyByIdUseCase {
  private readonly logger = new Logger(QueryAgencyByIdUseCase.name);

  constructor(private readonly agencyRepository: AgencyRepository) {}

  async execute(id: string): Promise<AgencyEntity | null> {
    this.logger.log(`Fetching agency by id: ${id}`);
    const agency = await this.agencyRepository.findById(id);
    this.logger.log(`Agency ${id} ${agency ? 'found' : 'not found'}`);
    return agency;
  }
}
