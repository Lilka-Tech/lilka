import type { UUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgencyVersionEntity } from '../entities/agency-version.entity';
import { AgencyVersionRepository } from '../repositories/agency-version.repository';
import { DeepPartial } from 'typeorm';

@Injectable()
export class UpdateVersionUseCase {
  constructor(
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
