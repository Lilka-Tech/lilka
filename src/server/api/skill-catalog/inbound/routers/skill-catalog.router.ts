import { ForbiddenException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { GetOrCreateUserUseCase } from '../../../users/domain/use-cases/get-or-create-user.use-case';
import type { MarketplaceContextData } from '../../../users/inbound/middlewares/marketplace-trpc.context';
import type { SkillCatalogEntryEntity } from '../../domain/entities/skill-catalog-entry.entity';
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
} from '../dtos/skill-catalog.dto';

function toOutput(e: SkillCatalogEntryEntity) {
  return {
    id: e.id,
    ref: e.ref,
    name: e.name,
    description: e.description,
    source: e.source,
    files: e.files,
    scripts: e.scripts,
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
export class SkillCatalogRouter {
  constructor(
    @InjectPinoLogger(SkillCatalogRouter.name)
    private readonly logger: PinoLogger,
    private readonly searchUseCase: SearchSkillCatalogUseCase,
    private readonly publishUseCase: PublishSkillUseCase,
    private readonly downloadUseCase: DownloadSkillUseCase,
    private readonly getOrCreateUserUseCase: GetOrCreateUserUseCase,
  ) {}

  @Query({ input: SearchSkillsInputSchema, output: SkillCatalogEntryOutputSchema.array() })
  async searchSkills(@Input() input: SearchSkillsInput) {
    this.logger.info(`Searching skills query="${input.query}"`);
    const results = await this.searchUseCase.execute(input.query, input.limit, input.source);
    return results.map(toOutput);
  }

  @Mutation({ input: PublishSkillInputSchema, output: SkillCatalogEntryOutputSchema })
  async publishSkill(@Ctx() ctx: MarketplaceContextData, @Input() input: PublishSkillInput) {
    this.logger.info(`Publishing skill name="${input.name}"`);
    if (!ctx.externalIdentity) throw new ForbiddenException('Authentication required');
    const user = await this.getOrCreateUserUseCase.execute(ctx.externalIdentity, ctx.displayName, ctx.email, ctx.avatarUrl);
    return toOutput(await this.publishUseCase.execute(user.id, input));
  }

  @Query({ input: DownloadSkillInputSchema, output: SkillCatalogEntryOutputSchema })
  async downloadSkill(@Input() input: DownloadSkillInput) {
    this.logger.info(`Downloading skill ref="${input.ref}"`);
    return toOutput(await this.downloadUseCase.execute(input.ref));
  }
}
