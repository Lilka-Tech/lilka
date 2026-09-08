import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { AgencyVersionRepository } from '@/server/lilka/agency-versions/application/repositories/agency-version.repository';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyVersionEntity } from '../entities/agency-version.entity';

@Injectable()
export class UpdateVersionUseCase {
  constructor(
    @InjectPinoLogger(UpdateVersionUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: AgencyVersionRepository,
  ) {}

  async execute(versionId: UUID, data: DeepPartial<AgencyVersionEntity>): Promise<AgencyVersionEntity> {
    this.logger.info(`Updating version ${versionId}`);

    const version = await this.repository.updateVersion(versionId, data);

    this.logger.info(`Updated version ${versionId}: ${JSON.stringify(version, null, 2)}`);

    return version;
  }
}
