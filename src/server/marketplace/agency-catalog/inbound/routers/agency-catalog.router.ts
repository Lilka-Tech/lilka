import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CurrentTenantContract } from '@/server/api/tenancy/domain/contracts/current-tenant.contract';
import { CurrentApiUserContract } from '@/server/api/users/domain/contracts/current-api-user.contract';
import type { MarketplaceContextData } from '@/server/api/users/inbound/middlewares/marketplace-trpc.context';
import { BrowseAgencyCatalogUseCase } from '../../domain/use-cases/browse-agency-catalog.use-case';
import { DownloadAgencyUseCase } from '../../domain/use-cases/download-agency.use-case';
import { PublishAgencyUseCase } from '../../domain/use-cases/publish-agency.use-case';
import {
  type AgencyCatalogEntryIdInput,
  AgencyCatalogEntryIdInputSchema,
  AgencyCatalogEntryOutputSchema,
  type BrowseAgencyCatalogInput,
  BrowseAgencyCatalogInputSchema,
  BrowseAgencyCatalogOutputSchema,
  type PublishAgencyInput,
  PublishAgencyInputSchema,
} from '../dtos/agency-catalog.dto';
import { toAgencyCatalogDownloadOutput, toBrowseAgencyCatalogOutput } from '../formatters/agency-catalog-response.formatter';
import { toPublishAgencyCommand } from '../mappers/agency-catalog-command.mapper';

@Router()
export class AgencyCatalogRouter {
  constructor(
    @InjectPinoLogger(AgencyCatalogRouter.name)
    private readonly logger: PinoLogger,
    private readonly browseUseCase: BrowseAgencyCatalogUseCase,
    private readonly publishUseCase: PublishAgencyUseCase,
    private readonly downloadUseCase: DownloadAgencyUseCase,
    private readonly currentApiUser: CurrentApiUserContract,
    private readonly currentTenant: CurrentTenantContract,
  ) {}

  @Query({ input: BrowseAgencyCatalogInputSchema, output: BrowseAgencyCatalogOutputSchema })
  async browseAgencies(@Input() input: BrowseAgencyCatalogInput) {
    this.logger.info(`Browsing agency catalog type=${input.type ?? 'all'}`);
    const result = await this.browseUseCase.execute(input);
    return toBrowseAgencyCatalogOutput(result.entries, result.total, input.page);
  }

  @Mutation({ input: PublishAgencyInputSchema, output: AgencyCatalogEntryOutputSchema })
  async publishAgency(@Ctx() ctx: MarketplaceContextData, @Input() input: PublishAgencyInput) {
    this.logger.info(`Publishing ${input.type} name="${input.name}"`);
    const userId = await this.currentApiUser.requireUserId(ctx);
    return toAgencyCatalogDownloadOutput(await this.publishUseCase.execute(userId, toPublishAgencyCommand(input)));
  }

  @Query({ input: AgencyCatalogEntryIdInputSchema, output: AgencyCatalogEntryOutputSchema })
  async downloadAgency(@Ctx() ctx: MarketplaceContextData, @Input() id: AgencyCatalogEntryIdInput) {
    this.logger.info(`Downloading agency id=${id}`);
    const userId = await this.currentApiUser.optionalUserId(ctx);
    const tenantId = userId ? (await this.currentTenant.require(ctx)).tenantId : null;
    return toAgencyCatalogDownloadOutput(await this.downloadUseCase.execute(id, userId, tenantId));
  }
}
