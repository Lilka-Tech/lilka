import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgencyCatalogEntryEntity } from '../entities/agency-catalog-entry.entity';
import { AgencyCatalogRepository } from '../repositories/agency-catalog.repository';

@Injectable()
export class BrowseAgencyCatalogUseCase {
  constructor(
    @InjectPinoLogger(BrowseAgencyCatalogUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: AgencyCatalogRepository,
  ) {}

  async execute(filter: { type?: string; page: number; limit: number }): Promise<{ entries: AgencyCatalogEntryEntity[]; total: number }> {
    this.logger.info(`Browsing agency catalog type=${filter.type ?? 'all'}`);
    return this.repository.browse(filter);
  }
}
