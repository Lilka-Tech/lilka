import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyVersionEntity } from '../entities/agency-version.entity';
import { AgencyVersionRepository } from '../repositories/agency-version.repository';

@Injectable()
export class SaveAsNewVersionUseCase {
  constructor(
    @InjectPinoLogger(SaveAsNewVersionUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: AgencyVersionRepository,
  ) {}

  async execute(agencyId: UUID): Promise<AgencyVersionEntity> {
    this.logger.info(`Saving as new version for agency ${agencyId}`);

    const version = await this.repository.saveAsNewVersion(agencyId);

    this.logger.info(`Saved as new version for agency ${agencyId}: ${JSON.stringify(version, null, 2)}`);

    return version;
  }
}
