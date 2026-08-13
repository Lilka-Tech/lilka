import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class QueryAgenciesByIdsUseCase {
  constructor(
    @InjectPinoLogger(QueryAgenciesByIdsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
  ) {}

  async execute(ids: UUID[]): Promise<AgencyEntity[]> {
    if (ids.length === 0) return [];

    this.logger.info(`Querying ${ids.length} agencies by ids`);
    const agencies = await this.agencyRepository.findAgenciesByIds(ids);
    this.logger.info(`Found ${agencies.length} agencies by ids`);
    return agencies;
  }
}
