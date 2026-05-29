import { Inject, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { SkillSourceContract } from '../contracts/skill-source.contract';
import { SKILL_SOURCES } from '../contracts/skill-sources.token';
import type { SkillCatalogEntryEntity } from '../entities/skill-catalog-entry.entity';
import { SkillCatalogRepository } from '../repositories/skill-catalog.repository';

@Injectable()
export class SearchSkillCatalogUseCase {
  constructor(
    @InjectPinoLogger(SearchSkillCatalogUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: SkillCatalogRepository,
    @Inject(SKILL_SOURCES)
    private readonly sources: SkillSourceContract[],
  ) {}

  async execute(query: string, limit: number, source?: string): Promise<SkillCatalogEntryEntity[]> {
    this.logger.info(`Searching skills query="${query}" limit=${limit}`);

    // First try cached results
    const cached = await this.repository.search(query, limit);
    if (cached.length >= limit) {
      this.logger.info(`Returning ${cached.length} cached results`);
      return cached;
    }

    // Fetch from external sources and cache
    const selectedSources = source ? this.sources.filter((s) => s.source === source) : this.sources;
    const externalResults = await Promise.all(selectedSources.map((s) => s.search(query, limit).catch(() => [])));

    for (const results of externalResults) {
      for (const result of results) {
        await this.repository.upsertByRef({
          ref: result.ref,
          name: result.name,
          description: result.description,
          source: result.ref.split(':')[0],
          files: result.files ?? null,
          scripts: result.scripts ?? null,
          lastIndexedAt: new Date(),
        });
      }
    }

    const final = await this.repository.search(query, limit);
    this.logger.info(`Returning ${final.length} results`);
    return final;
  }
}
