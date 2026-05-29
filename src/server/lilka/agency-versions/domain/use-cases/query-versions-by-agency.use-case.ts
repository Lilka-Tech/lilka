import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyVersionEntity } from '../entities/agency-version.entity';
import { AgencyVersionRepository } from '../repositories/agency-version.repository';

@Injectable()
export class QueryVersionsByAgencyUseCase {
  constructor(
    @InjectPinoLogger(QueryVersionsByAgencyUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: AgencyVersionRepository,
  ) {}

  async execute(agencyId: UUID): Promise<AgencyVersionEntity[]> {
    this.logger.info(`Querying versions for agency ${agencyId}`);

    const versions = await this.repository.findVersionsByAgency(agencyId);

    this.logger.info(`Querying versions for agency ${agencyId}: ${JSON.stringify(versions, null, 2)}`);

    return versions;
  }
}
