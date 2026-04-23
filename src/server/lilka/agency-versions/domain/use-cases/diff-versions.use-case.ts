import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { DiffAgencyVersionsResponse } from '../dtos/agency-version.dto';
import { AgencyVersionRepository } from '../repositories/agency-version.repository';
import { SnapshotDiffService } from '../services/snapshot-diff.service';
import type { SnapshotData } from '../dtos/agency-version.dto';

@Injectable()
export class DiffVersionsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repository: AgencyVersionRepository,
    private readonly snapshotDiffService: SnapshotDiffService,
  ) {}

  async execute(fromVersionId: string, toVersionId: string): Promise<DiffAgencyVersionsResponse> {
    this.logger.info(`input=${JSON.stringify({ fromVersionId, toVersionId })}`);
    try {
      const [from, to] = await Promise.all([this.repository.findById(fromVersionId), this.repository.findById(toVersionId)]);
      if (!from) throw new NotFoundException(`Agency version ${fromVersionId} not found`);
      if (!to) throw new NotFoundException(`Agency version ${toVersionId} not found`);
      const fromSnap = JSON.parse(from.snapshotJson) as SnapshotData;
      const toSnap = JSON.parse(to.snapshotJson) as SnapshotData;
      const result = this.snapshotDiffService.diff(fromSnap, toSnap);
      this.logger.info('completed');
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
