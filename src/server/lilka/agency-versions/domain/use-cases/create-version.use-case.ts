import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgencySnapshotterContract } from '../contracts/agency-snapshotter.contract';
import type { CreateAgencyVersionInput } from '../dtos/agency-version.dto';
import { AgencyVersionEntity } from '../entities/agency-version.entity';
import { AgencyVersionRepository } from '../repositories/agency-version.repository';
import { VersionLabelService } from '../services/version-label.service';

@Injectable()
export class CreateVersionUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repository: AgencyVersionRepository,
    private readonly snapshotter: AgencySnapshotterContract,
    private readonly versionLabelService: VersionLabelService,
  ) {}

  async execute(data: CreateAgencyVersionInput): Promise<AgencyVersionEntity> {
    this.logger.info(`input=${JSON.stringify({ agencyId: data.agencyId, versionLabel: data.versionLabel })}`);
    try {
      const snapshot = await this.snapshotter.takeSnapshot(data.agencyId);
      const existing = await this.repository.findByAgency(data.agencyId);
      const label = data.versionLabel ?? this.versionLabelService.generateNext(existing);
      // TODO: runCount is populated by a background job; left at default 0 for now.
      const result = await this.repository.create({
        agencyId: data.agencyId,
        versionLabel: label,
        message: data.message,
        authorName: data.authorName,
        snapshotJson: JSON.stringify(snapshot),
      });
      this.logger.info(`completed id=${result.id} label=${result.versionLabel}`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
