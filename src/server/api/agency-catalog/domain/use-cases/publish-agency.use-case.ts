import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { PublishAgencyInput } from '../../inbound/dtos/agency-catalog.dto';
import type { AgencyCatalogEntryEntity } from '../entities/agency-catalog-entry.entity';
import { AgencyCatalogRepository } from '../repositories/agency-catalog.repository';

@Injectable()
export class PublishAgencyUseCase {
  constructor(
    @InjectPinoLogger(PublishAgencyUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: AgencyCatalogRepository,
  ) {}

  async execute(publisherId: string, input: PublishAgencyInput): Promise<AgencyCatalogEntryEntity> {
    this.logger.info(`Publishing ${input.type} name="${input.name}" by publisher=${publisherId}`);
    const ref = `${input.type}:${publisherId}/${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    const entry = await this.repository.save({
      ref,
      name: input.name,
      description: input.description,
      type: input.type,
      packageJson: input.packageJson,
      version: input.version ?? null,
      publisherId,
      price: input.price,
      currency: input.currency,
      tags: input.tags,
      status: 'published',
      publishedAt: new Date(),
    });
    this.logger.info(`Published id=${entry.id} ref=${ref}`);
    return entry;
  }
}
