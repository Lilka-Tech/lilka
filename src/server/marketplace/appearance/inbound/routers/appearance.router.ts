import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { CurrentApiUserContract } from '@/server/api/users/domain/contracts/current-api-user.contract';
import type { MarketplaceContextData } from '@/server/api/users/inbound/middlewares/marketplace-trpc.context';
import { BrowseAppearanceCatalogUseCase } from '../../domain/use-cases/browse-appearance-catalog.use-case';
import { GetAppearanceIconUseCase } from '../../domain/use-cases/get-appearance-icon.use-case';
import { GetAppearanceThemeUseCase } from '../../domain/use-cases/get-appearance-theme.use-case';
import { PublishAppearanceIconUseCase } from '../../domain/use-cases/publish-appearance-icon.use-case';
import { PublishAppearanceThemeUseCase } from '../../domain/use-cases/publish-appearance-theme.use-case';
import {
  AppearanceCatalogListingOutputSchema,
  type AppearanceIconPayload,
  AppearanceIconPayloadSchema,
  AppearanceIconResponseSchema,
  type AppearanceThemePayload,
  AppearanceThemePayloadSchema,
  AppearanceThemeResponseSchema,
  type BrowseAppearanceInput,
  BrowseAppearanceInputSchema,
} from '../dtos/appearance.dto';

@Router()
export class AppearanceRouter {
  constructor(
    @InjectPinoLogger(AppearanceRouter.name)
    private readonly logger: PinoLogger,
    private readonly currentApiUser: CurrentApiUserContract,
    private readonly publishThemeUseCase: PublishAppearanceThemeUseCase,
    private readonly getThemeUseCase: GetAppearanceThemeUseCase,
    private readonly publishIconUseCase: PublishAppearanceIconUseCase,
    private readonly getIconUseCase: GetAppearanceIconUseCase,
    private readonly browseCatalogUseCase: BrowseAppearanceCatalogUseCase,
  ) {}

  @Mutation({ input: AppearanceThemePayloadSchema, output: AppearanceThemeResponseSchema })
  async publishTheme(@Ctx() ctx: MarketplaceContextData, @Input() payload: AppearanceThemePayload) {
    const publisherId = await this.currentApiUser.requireUserId(ctx);
    this.logger.info(`Publishing theme name=${payload.name}`);
    return this.publishThemeUseCase.execute(payload, publisherId);
  }

  @Query({ input: z.string(), output: AppearanceThemeResponseSchema })
  async getTheme(@Input() marketplaceId: string) {
    this.logger.info(`Getting theme marketplaceId=${marketplaceId}`);
    return this.getThemeUseCase.execute(marketplaceId);
  }

  @Mutation({ input: AppearanceIconPayloadSchema, output: AppearanceIconResponseSchema })
  async publishIcon(@Ctx() ctx: MarketplaceContextData, @Input() payload: AppearanceIconPayload) {
    const publisherId = await this.currentApiUser.requireUserId(ctx);
    this.logger.info(`Publishing icon name=${payload.name}`);
    return this.publishIconUseCase.execute(payload, publisherId);
  }

  @Query({ input: z.string(), output: AppearanceIconResponseSchema })
  async getIcon(@Input() marketplaceId: string) {
    this.logger.info(`Getting icon marketplaceId=${marketplaceId}`);
    return this.getIconUseCase.execute(marketplaceId);
  }

  @Query({ input: BrowseAppearanceInputSchema, output: AppearanceCatalogListingOutputSchema.array() })
  async browseCatalogThemes(@Input() input: BrowseAppearanceInput) {
    this.logger.info(`Browsing catalog themes query="${input.query}"`);
    return this.browseCatalogUseCase.browseThemes(input.query, input.limit);
  }

  @Query({ input: BrowseAppearanceInputSchema, output: AppearanceCatalogListingOutputSchema.array() })
  async browseCatalogIcons(@Input() input: BrowseAppearanceInput) {
    this.logger.info(`Browsing catalog icons query="${input.query}"`);
    return this.browseCatalogUseCase.browseIcons(input.query, input.limit);
  }
}
