import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class QueryAgenciesUseCase {
  constructor(
    @InjectPinoLogger(QueryAgenciesUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
  ) {}

  async execute(projectId?: UUID): Promise<AgencyEntity[]> {
    if (projectId) {
      this.logger.info(`Querying agencies for project ${projectId}`);
      const agencies = await this.agencyRepository.findByProjectId(projectId);
      this.logger.info(`Agencies found for project: ${agencies.length}`);
      return agencies;
    }

    this.logger.info('Querying agencies');
    const agencies = await this.agencyRepository.findAll();
    this.logger.info(`Agencies found: ${agencies.length}`);
    return agencies;
  }
}
