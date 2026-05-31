import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { LIVE_SKILL_SEARCH_QUERIES } from '@/server/shared/marketplace/marketplace-seed.constants';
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

    const trimmed = query.trim();
    const cached = await this.repository.search(trimmed, limit);
    if (cached.length >= limit) {
      this.logger.info(`Returning ${cached.length} cached results`);
      return cached;
    }

    if (cached.length > 0) {
      this.logger.info(`Returning ${cached.length} cached results without live fetch`);
      return cached;
    }

    const selectedSources = source ? this.sources.filter((s) => s.source === source) : this.sources;
    const queriesToFetch = trimmed.length >= 2 ? [trimmed] : [...LIVE_SKILL_SEARCH_QUERIES];

    for (const searchQuery of queriesToFetch) {
      const externalResults = await Promise.all(selectedSources.map((s) => s.search(searchQuery, limit).catch(() => [])));

      for (const results of externalResults) {
        for (const result of results) {
          try {
            await this.repository.upsertByRef(buildSkillCatalogIndexPatch(result));
          } catch (err) {
            if (err instanceof ConflictException) {
              this.logger.warn(`Skipped skill index update for ${result.ref}: ${err.message}`);
              continue;
            }
            throw err;
          }
        }
      }

      const refreshed = await this.repository.search(trimmed, limit);
      if (refreshed.length >= limit) {
        this.logger.info(`Returning ${refreshed.length} results after live fetch`);
        return refreshed;
      }
    }

    const final = await this.repository.search(trimmed, limit);
    this.logger.info(`Returning ${final.length} results`);
    return final;
  }
}

function buildSkillCatalogIndexPatch(result: {
  ref: string;
  name: string;
  description: string;
  files?: { path: string; content: string }[] | null;
  scripts?: { name: string; description?: string; args?: Record<string, string> }[] | null;
}) {
  const patch: {
    ref: string;
    name: string;
    description: string;
    source: string;
    lastIndexedAt: Date;
    files?: { path: string; content: string }[];
    scripts?: { name: string; description?: string; args?: Record<string, string> }[];
  } = {
    ref: result.ref,
    name: result.name,
    description: result.description,
    source: result.ref.split(':')[0],
    lastIndexedAt: new Date(),
  };

  if (result.files?.length) patch.files = result.files;
  if (result.scripts?.length) patch.scripts = result.scripts;

  return patch;
}
