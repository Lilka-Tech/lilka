import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgencyVersionRepository } from '@/server/lilka/agency-versions/application/repositories/agency-version.repository';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyVersionEntity } from '../entities/agency-version.entity';

@Injectable()
export class GetCurrentVersionUseCase {
  constructor(
    @InjectPinoLogger(GetCurrentVersionUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: AgencyVersionRepository,
  ) {}

  async execute(agencyId: UUID): Promise<AgencyVersionEntity> {
    this.logger.info(`Querying version for agency ${agencyId}`);

    const version = await this.repository.getCurrentVersionByAgencyId(agencyId);

    this.logger.info(`Querying version for agency ${agencyId}: ${JSON.stringify(version, null, 2)}`);

    return version;
  }
}
