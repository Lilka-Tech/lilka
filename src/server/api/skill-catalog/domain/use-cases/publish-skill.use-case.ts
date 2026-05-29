import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { PublishSkillInput } from '../../inbound/dtos/skill-catalog.dto';
import type { SkillCatalogEntryEntity } from '../entities/skill-catalog-entry.entity';
import { SkillCatalogRepository } from '../repositories/skill-catalog.repository';

@Injectable()
export class PublishSkillUseCase {
  constructor(
    @InjectPinoLogger(PublishSkillUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: SkillCatalogRepository,
  ) {}

  async execute(publisherId: string, input: PublishSkillInput): Promise<SkillCatalogEntryEntity> {
    this.logger.info(`Publishing skill name="${input.name}" by publisher=${publisherId}`);
    const ref = `lilka-published:${publisherId}/${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    const entry = await this.repository.upsertByRef({
      ref,
      name: input.name,
      description: input.description,
      source: 'lilka-published',
      files: input.files,
      scripts: input.scripts,
      version: input.version ?? null,
      publisherId,
      price: input.price,
      currency: input.currency,
      tags: input.tags,
      status: 'published',
      publishedAt: new Date(),
      lastIndexedAt: new Date(),
    });
    this.logger.info(`Skill published id=${entry.id} ref=${ref}`);
    return entry;
  }
}
