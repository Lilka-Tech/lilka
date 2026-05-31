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
    this.logger.info(`Searching skills query="${query}" limit=${limit} source=${source ?? 'all'}`);

    const trimmed = query.trim();
    const cached = await this.repository.search(trimmed, limit, source);
    if (trimmed.length === 0 && cached.length >= limit) {
      this.logger.info(`Returning ${cached.length} cached browse results`);
      return cached;
    }

    const selectedSources = source ? this.sources.filter((s) => s.source === source) : this.sources;
    const queriesToFetch = trimmed.length >= 2 ? [trimmed] : [...LIVE_SKILL_SEARCH_QUERIES];
    const externalEntries: SkillCatalogEntryEntity[] = [];

    for (const searchQuery of queriesToFetch) {
      const externalResults = await Promise.all(selectedSources.map((s) => s.search(searchQuery, limit).catch(() => [])));

      for (const results of externalResults) {
        for (const result of results) {
          try {
            const saved = await this.repository.upsertByRef(buildSkillCatalogIndexPatch(result));
            externalEntries.push(saved);
          } catch (err) {
            if (err instanceof ConflictException) {
              this.logger.warn(`Skipped skill index update for ${result.ref}: ${err.message}`);
              continue;
            }
            throw err;
          }
        }
      }

      const refreshed = mergeSkillResults(await this.repository.search(trimmed, limit, source), externalEntries, source);
      if (refreshed.length >= limit) {
        const limited = refreshed.slice(0, limit);
        this.logger.info(`Returning ${limited.length} results after live fetch`);
        return limited;
      }
    }

    const final = mergeSkillResults(await this.repository.search(trimmed, limit, source), externalEntries, source).slice(0, limit);
    this.logger.info(`Returning ${final.length} results`);
    return final;
  }
}

function mergeSkillResults(cached: SkillCatalogEntryEntity[], external: SkillCatalogEntryEntity[], source?: string): SkillCatalogEntryEntity[] {
  const seen = new Set<string>();
  const merged: SkillCatalogEntryEntity[] = [];

  for (const entry of [...cached, ...external]) {
    if (source && entry.source !== source) continue;
    if (seen.has(entry.ref)) continue;
    seen.add(entry.ref);
    merged.push(entry);
  }

  return merged;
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
