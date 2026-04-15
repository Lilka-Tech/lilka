import { Injectable } from '@nestjs/common';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class QueryAgencyByIdUseCase {
  constructor(private readonly logger: PinoLogger, private readonly agencyRepository: AgencyRepository) {
    this.logger.setContext(QueryAgencyByIdUseCase.name);}

  async execute(id: string): Promise<AgencyEntity | null> {
    this.logger.info(`Fetching agency by id: ${id}`);
    const agency = await this.agencyRepository.findById(id);
    this.logger.info(`Agency ${id} ${agency ? 'found' : 'not found'}`);
    return agency;
  }
}
