import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgencyVersionRepository } from '@/server/lilka/agency-versions/application/repositories/agency-version.repository';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyVersionEntity } from '../entities/agency-version.entity';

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
