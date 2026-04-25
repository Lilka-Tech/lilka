import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgencyRestorerContract } from '../contracts/agency-restorer.contract';
import type { SnapshotData } from '../dtos/agency-version.dto';
import { AgencyVersionEntity } from '../entities/agency-version.entity';
import { AgencyVersionRepository } from '../repositories/agency-version.repository';

@Injectable()
export class RevertToVersionUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repository: AgencyVersionRepository,
    private readonly restorer: AgencyRestorerContract,
  ) {}

  async execute(versionId: string): Promise<AgencyVersionEntity> {
    this.logger.info(`input=${JSON.stringify({ versionId })}`);
    try {
      const version = await this.repository.findById(versionId);
      if (!version) {
        this.logger.error(`error=Version ${versionId} not found`);
        throw new NotFoundException(`Agency version ${versionId} not found`);
      }
      const snapshot = JSON.parse(version.snapshotJson) as SnapshotData;
      await this.restorer.restoreSnapshot(version.agencyId, snapshot);
      this.logger.info(`completed agencyId=${version.agencyId}`);
      return version;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
