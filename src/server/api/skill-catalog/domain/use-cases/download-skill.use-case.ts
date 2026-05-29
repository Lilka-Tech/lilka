import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { SkillSourceContract } from '../contracts/skill-source.contract';
import { SKILL_SOURCES } from '../contracts/skill-sources.token';
import type { SkillCatalogEntryEntity } from '../entities/skill-catalog-entry.entity';
import { SkillCatalogRepository } from '../repositories/skill-catalog.repository';

@Injectable()
export class DownloadSkillUseCase {
  constructor(
    @InjectPinoLogger(DownloadSkillUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: SkillCatalogRepository,
    @Inject(SKILL_SOURCES)
    private readonly sources: SkillSourceContract[],
  ) {}

  async execute(ref: string): Promise<SkillCatalogEntryEntity> {
    this.logger.info(`Downloading skill ref=${ref}`);

    const cached = await this.repository.findByRef(ref);
    if (cached?.files?.length) {
      await this.repository.incrementDownloadCount(cached.id);
      this.logger.info(`Returning cached skill id=${cached.id}`);
      return cached;
    }

    // Fetch content from source
    const sourceName = ref.split(':')[0];
    const source = this.sources.find((s) => s.source === sourceName);
    if (source) {
      const content = await source.fetchContent(ref);
      if (content) {
        const entry = await this.repository.upsertByRef({
          ref,
          name: content.name,
          description: content.description,
          source: sourceName,
          files: content.files ?? null,
          scripts: content.scripts ?? null,
          lastIndexedAt: new Date(),
        });
        await this.repository.incrementDownloadCount(entry.id);
        this.logger.info(`Fetched and cached skill id=${entry.id}`);
        return entry;
      }
    }

    if (cached) {
      await this.repository.incrementDownloadCount(cached.id);
      return cached;
    }

    throw new NotFoundException(`Skill not found: ${ref}`);
  }
}
