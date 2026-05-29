import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class QueryAgencyByIdUseCase {
  constructor(
    @InjectPinoLogger(QueryAgencyByIdUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
  ) {}

  async execute(id: UUID): Promise<AgencyEntity> {
    this.logger.info(`Querying agency with id ${id}`);

    const agency = await this.agencyRepository.findById(id);

    this.logger.info(`Agency with id ${id} found`);

    return agency;
  }
}
