import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { estimateReadingTimeMinutes } from '../../domain/dtos/paper.commands';
import { PaperRepository } from '../../domain/repositories/paper.repository';
import { isPapersSeedDisabled } from '../../domain/services/paper-runtime.config';
import { INITIAL_PAPERS } from './initial-papers.data';

@Injectable()
export class PaperSeedService implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(PaperSeedService.name)
    private readonly logger: PinoLogger,
    private readonly papers: PaperRepository,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (isPapersSeedDisabled()) {
      return;
    }
    await this.seed();
  }

  async seed(): Promise<number> {
    let inserted = 0;

    for (const paper of INITIAL_PAPERS) {
      const existing = await this.papers.findBySlug(paper.slug);
      if (existing) {
        continue;
      }

      await this.papers.create({
        slug: paper.slug,
        title: paper.title,
        subtitle: paper.subtitle,
        summary: paper.summary,
        category: paper.category,
        badge: paper.badge ?? null,
        tags: paper.tags,
        authors: paper.authors,
        status: paper.status,
        bodyMarkdown: paper.bodyMarkdown,
        benchmarks: paper.benchmarks ?? null,
        readingTimeMinutes: paper.readingTimeMinutes ?? estimateReadingTimeMinutes(paper.bodyMarkdown),
        featured: paper.featured,
        publishedAt: paper.publishedAt ? new Date(paper.publishedAt) : new Date(),
      });
      inserted += 1;
      this.logger.info({ slug: paper.slug }, 'Seeded initial paper');
    }

    return inserted;
  }
}
