import { ForbiddenException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { GetOrCreateUserUseCase } from '../../../users/domain/use-cases/get-or-create-user.use-case';
import type { MarketplaceContextData } from '../../../users/inbound/middlewares/marketplace-trpc.context';
import type { AgencyCatalogEntryEntity } from '../../domain/entities/agency-catalog-entry.entity';
import { BrowseAgencyCatalogUseCase } from '../../domain/use-cases/browse-agency-catalog.use-case';
import { DownloadAgencyUseCase } from '../../domain/use-cases/download-agency.use-case';
import { PublishAgencyUseCase } from '../../domain/use-cases/publish-agency.use-case';
import {
  AgencyCatalogEntryOutputSchema,
  type BrowseAgencyCatalogInput,
  BrowseAgencyCatalogInputSchema,
  BrowseAgencyCatalogOutputSchema,
  type PublishAgencyInput,
  PublishAgencyInputSchema,
} from '../dtos/agency-catalog.dto';

function toOutput(e: AgencyCatalogEntryEntity) {
  return {
    id: e.id,
    ref: e.ref,
    name: e.name,
    description: e.description,
    type: e.type,
    packageJson: e.packageJson,
    version: e.version,
    publisherId: e.publisherId,
    price: e.price,
    currency: e.currency,
    status: e.status,
    tags: e.tags,
    downloadCount: e.downloadCount,
  };
}

@Router()
export class AgencyCatalogRouter {
  constructor(
    @InjectPinoLogger(AgencyCatalogRouter.name)
    private readonly logger: PinoLogger,
    private readonly browseUseCase: BrowseAgencyCatalogUseCase,
    private readonly publishUseCase: PublishAgencyUseCase,
    private readonly downloadUseCase: DownloadAgencyUseCase,
    private readonly getOrCreateUserUseCase: GetOrCreateUserUseCase,
  ) {}

  @Query({ input: BrowseAgencyCatalogInputSchema, output: BrowseAgencyCatalogOutputSchema })
  async browseAgencies(@Input() input: BrowseAgencyCatalogInput) {
    this.logger.info(`Browsing agency catalog type=${input.type ?? 'all'}`);
    const result = await this.browseUseCase.execute(input);
    return { entries: result.entries.map(toOutput), total: result.total, page: input.page };
  }

  @Mutation({ input: PublishAgencyInputSchema, output: AgencyCatalogEntryOutputSchema })
  async publishAgency(@Ctx() ctx: MarketplaceContextData, @Input() input: PublishAgencyInput) {
    this.logger.info(`Publishing ${input.type} name="${input.name}"`);
    if (!ctx.externalIdentity) throw new ForbiddenException('Authentication required');
    const user = await this.getOrCreateUserUseCase.execute(ctx.externalIdentity, ctx.displayName, ctx.email, ctx.avatarUrl);
    return toOutput(await this.publishUseCase.execute(user.id, input));
  }

  @Query({ input: z.string(), output: AgencyCatalogEntryOutputSchema })
  async downloadAgency(@Ctx() ctx: MarketplaceContextData, @Input() id: string) {
    this.logger.info(`Downloading agency id=${id}`);
    const userId = ctx.externalIdentity
      ? (await this.getOrCreateUserUseCase.execute(ctx.externalIdentity, ctx.displayName, ctx.email, ctx.avatarUrl)).id
      : null;
    return toOutput(await this.downloadUseCase.execute(id, userId));
  }
}
