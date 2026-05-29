import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyVersionEntity } from '../entities/agency-version.entity';
import { AgencyVersionRepository } from '../repositories/agency-version.repository';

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
