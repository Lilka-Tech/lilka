import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyVersionEntity } from '../entities/agency-version.entity';
import { AgencyVersionRepository } from '../repositories/agency-version.repository';

@Injectable()
export class SetCurrentVersionUseCase {
  constructor(
    @InjectPinoLogger(SetCurrentVersionUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: AgencyVersionRepository,
  ) {}

  async execute(agencyId: UUID, versionId: UUID): Promise<AgencyVersionEntity> {
    this.logger.info(`Setting current version ${versionId}`);

    const version = await this.repository.markVersionAsCurrent(agencyId, versionId);

    this.logger.info(`Set current version ${versionId}: ${JSON.stringify(version, null, 2)}`);

    return version;
  }
}
