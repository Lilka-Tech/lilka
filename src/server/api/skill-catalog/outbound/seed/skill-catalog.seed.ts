import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { MARKETPLACE_PUBLISHER_SKILLS_SH, SEED_SKILL_SEARCH_QUERIES, SEED_SKILL_TARGET_COUNT } from '@/server/shared/marketplace/marketplace-seed.constants';
import type { SkillSourceContract } from '../../domain/contracts/skill-source.contract';
import { SKILL_SOURCES } from '../../domain/contracts/skill-sources.token';
import { SkillCatalogRepository } from '../../domain/repositories/skill-catalog.repository';

@Injectable()
export class SkillCatalogSeed implements OnModuleInit {
  constructor(
    @InjectPinoLogger(SkillCatalogSeed.name)
    private readonly logger: PinoLogger,
    private readonly repository: SkillCatalogRepository,
    @Inject(SKILL_SOURCES)
    private readonly sources: SkillSourceContract[],
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV === 'test' || process.env.LILKA_SKIP_MARKETPLACE_SEEDS === 'true') return;
    this.seedInBackground();
  }

  private seedInBackground(): void {
    this.seed().catch((err) => {
      this.logger.warn(`Skill catalog seed failed: ${err instanceof Error ? err.message : String(err)}`);
    });
  }

  private async seed(): Promise<void> {
    const source = this.sources.find((item) => item.source === MARKETPLACE_PUBLISHER_SKILLS_SH);
    if (!source) {
      this.logger.warn('Skill catalog seed skipped: skills-sh source adapter not registered');
      return;
    }

    const seededRefs = new Set<string>();

    for (const query of SEED_SKILL_SEARCH_QUERIES) {
      if (seededRefs.size >= SEED_SKILL_TARGET_COUNT) break;

      try {
        const results = await source.search(query, 3);
        for (const result of results) {
          if (seededRefs.size >= SEED_SKILL_TARGET_COUNT) break;
          if (seededRefs.has(result.ref)) continue;

          const existing = await this.repository.findByRef(result.ref);
          if (existing?.files?.length) {
            seededRefs.add(result.ref);
            continue;
          }

          const content = await source.fetchContent(result.ref);
          if (!content?.files?.length) continue;

          await this.repository.upsertByRef({
            ref: result.ref,
            name: content.name,
            description: content.description,
            source: MARKETPLACE_PUBLISHER_SKILLS_SH,
            files: content.files,
            scripts: content.scripts ?? null,
            publisherId: MARKETPLACE_PUBLISHER_SKILLS_SH,
            status: 'published',
            publishedAt: new Date(),
            lastIndexedAt: new Date(),
          });
          seededRefs.add(result.ref);
          this.logger.info(`Seeded skill: ${content.name}`);
        }
      } catch (err) {
        this.logger.warn(`Skipped skill seed query "${query}": ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    this.logger.info(`Skill catalog seed complete (${seededRefs.size} skills)`);
  }
}
