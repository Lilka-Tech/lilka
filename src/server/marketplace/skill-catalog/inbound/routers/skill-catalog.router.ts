import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CurrentTenantContract } from '@/server/api/tenancy/domain/contracts/current-tenant.contract';
import { CurrentApiUserContract } from '@/server/api/users/domain/contracts/current-api-user.contract';
import type { MarketplaceContextData } from '@/server/api/users/inbound/middlewares/marketplace-trpc.context';
import { DownloadSkillUseCase } from '../../domain/use-cases/download-skill.use-case';
import { PublishSkillUseCase } from '../../domain/use-cases/publish-skill.use-case';
import { SearchSkillCatalogUseCase } from '../../domain/use-cases/search-skill-catalog.use-case';
import {
  type DownloadSkillInput,
  DownloadSkillInputSchema,
  type PublishSkillInput,
  PublishSkillInputSchema,
  type SearchSkillsInput,
  SearchSkillsInputSchema,
  SkillCatalogEntryOutputSchema,
  SkillCatalogListingOutputSchema,
} from '../dtos/skill-catalog.dto';
import { toSkillCatalogDownloadOutput, toSkillCatalogListingOutput } from '../formatters/skill-catalog-response.formatter';
import { toPublishSkillCommand } from '../mappers/skill-catalog-command.mapper';

@Router()
export class SkillCatalogRouter {
  constructor(
    @InjectPinoLogger(SkillCatalogRouter.name)
    private readonly logger: PinoLogger,
    private readonly searchUseCase: SearchSkillCatalogUseCase,
    private readonly publishUseCase: PublishSkillUseCase,
    private readonly downloadUseCase: DownloadSkillUseCase,
    private readonly currentApiUser: CurrentApiUserContract,
    private readonly currentTenant: CurrentTenantContract,
  ) {}

  @Query({ input: SearchSkillsInputSchema, output: SkillCatalogListingOutputSchema.array() })
  async searchSkills(@Input() input: SearchSkillsInput) {
    this.logger.info(`Searching skills query="${input.query}"`);
    const results = await this.searchUseCase.execute(input.query, input.limit, input.source);
    return results.map(toSkillCatalogListingOutput);
  }

  @Mutation({ input: PublishSkillInputSchema, output: SkillCatalogEntryOutputSchema })
  async publishSkill(@Ctx() ctx: MarketplaceContextData, @Input() input: PublishSkillInput) {
    this.logger.info(`Publishing skill name="${input.name}"`);
    const userId = await this.currentApiUser.requireUserId(ctx);
    return toSkillCatalogDownloadOutput(await this.publishUseCase.execute(userId, toPublishSkillCommand(input)));
  }

  @Query({ input: DownloadSkillInputSchema, output: SkillCatalogEntryOutputSchema })
  async downloadSkill(@Ctx() ctx: MarketplaceContextData, @Input() input: DownloadSkillInput) {
    this.logger.info(`Downloading skill ref="${input.ref}"`);
    const userId = await this.currentApiUser.optionalUserId(ctx);
    const tenantId = userId ? (await this.currentTenant.require(ctx)).tenantId : null;
    return toSkillCatalogDownloadOutput(await this.downloadUseCase.execute(input.ref, userId, tenantId));
  }
}
