import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgencyCatalogEntryEntity } from '../entities/agency-catalog-entry.entity';
import { AgencyCatalogRepository } from '../repositories/agency-catalog.repository';

@Injectable()
export class DownloadAgencyUseCase {
  constructor(
    @InjectPinoLogger(DownloadAgencyUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: AgencyCatalogRepository,
  ) {}

  async execute(id: string, userId: string | null): Promise<AgencyCatalogEntryEntity> {
    this.logger.info(`Downloading agency id=${id}`);
    const entry = await this.repository.findById(id);
    if (!entry) throw new NotFoundException('Entry not found');
    if (entry.status !== 'published' && entry.publisherId !== userId) throw new ForbiddenException('Not available');
    if (entry.price > 0 && entry.publisherId !== userId) throw new ForbiddenException('Purchase required');
    await this.repository.incrementDownloadCount(id);
    this.logger.info(`Downloaded id=${id}`);
    return entry;
  }
}
