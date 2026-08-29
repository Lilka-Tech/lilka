import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { SkillCatalogEntryEntity } from '../entities/skill-catalog-entry.entity';
import { SkillCatalogRepository } from '../repositories/skill-catalog.repository';

@Injectable()
export class SearchSkillCatalogUseCase {
  constructor(
    @InjectPinoLogger(SearchSkillCatalogUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: SkillCatalogRepository,
  ) {}

  async execute(query: string, limit: number, source?: string): Promise<SkillCatalogEntryEntity[]> {
    this.logger.info(`Searching skills query="${query}" limit=${limit} source=${source ?? 'all'}`);

    const results = await this.repository.search(query.trim(), limit, source);
    this.logger.info(`Returning ${results.length} commercial listings`);
    return results;
  }
}
