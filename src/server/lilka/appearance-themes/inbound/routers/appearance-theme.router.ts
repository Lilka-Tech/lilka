import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { ActivateAppearanceThemeUseCase } from '../../domain/use-cases/activate-appearance-theme.use-case';
import { DeleteAppearanceThemeUseCase } from '../../domain/use-cases/delete-appearance-theme.use-case';
import { InstallMarketplaceAppearanceThemeUseCase } from '../../domain/use-cases/install-marketplace-appearance-theme.use-case';
import { PublishMarketplaceAppearanceThemeUseCase } from '../../domain/use-cases/publish-marketplace-appearance-theme.use-case';
import { QueryActiveAppearanceThemeUseCase } from '../../domain/use-cases/query-active-appearance-theme.use-case';
import { QueryAppearanceThemesUseCase } from '../../domain/use-cases/query-appearance-themes.use-case';
import {
  AppearanceThemeIdInput,
  AppearanceThemeIdInputSchema,
  AppearanceThemeListResponseSchema,
  AppearanceThemeResponseSchema,
  DeleteAppearanceThemeResponseSchema,
  InstallMarketplaceAppearanceThemeInput,
  InstallMarketplaceAppearanceThemeInputSchema,
  MarketplaceAppearanceThemeListResponseSchema,
  PublishMarketplaceAppearanceThemeInput,
  PublishMarketplaceAppearanceThemeInputSchema,
  SearchMarketplaceAppearanceThemesInput,
  SearchMarketplaceAppearanceThemesInputSchema,
} from '../dtos/appearance-theme.dto';

@Router({ alias: 'appearanceThemeRouter' })
export class AppearanceThemeRouter {
  constructor(
    private readonly queryAppearanceThemesUseCase: QueryAppearanceThemesUseCase,
    private readonly queryActiveAppearanceThemeUseCase: QueryActiveAppearanceThemeUseCase,
    private readonly installMarketplaceAppearanceThemeUseCase: InstallMarketplaceAppearanceThemeUseCase,
    private readonly publishMarketplaceAppearanceThemeUseCase: PublishMarketplaceAppearanceThemeUseCase,
    private readonly activateAppearanceThemeUseCase: ActivateAppearanceThemeUseCase,
    private readonly deleteAppearanceThemeUseCase: DeleteAppearanceThemeUseCase,
  ) {}

  @Query({ output: AppearanceThemeListResponseSchema })
  async queryAppearanceThemes() {
    return this.queryAppearanceThemesUseCase.execute();
  }

  @Query({ output: AppearanceThemeResponseSchema })
  async queryActiveAppearanceTheme() {
    return this.queryActiveAppearanceThemeUseCase.execute();
  }

  @Mutation({ input: InstallMarketplaceAppearanceThemeInputSchema, output: AppearanceThemeResponseSchema })
  async installMarketplaceAppearanceTheme(@Input() input: InstallMarketplaceAppearanceThemeInput) {
    return this.installMarketplaceAppearanceThemeUseCase.execute(input);
  }

  @Mutation({ input: PublishMarketplaceAppearanceThemeInputSchema, output: AppearanceThemeResponseSchema })
  async publishMarketplaceAppearanceTheme(@Input() input: PublishMarketplaceAppearanceThemeInput) {
    return this.publishMarketplaceAppearanceThemeUseCase.execute(input.id);
  }

  @Mutation({ input: AppearanceThemeIdInputSchema, output: AppearanceThemeResponseSchema })
  async activateAppearanceTheme(@Input() input: AppearanceThemeIdInput) {
    return this.activateAppearanceThemeUseCase.execute(input.id);
  }

  @Mutation({ input: AppearanceThemeIdInputSchema, output: DeleteAppearanceThemeResponseSchema })
  async deleteAppearanceTheme(@Input() input: AppearanceThemeIdInput) {
    return this.deleteAppearanceThemeUseCase.execute(input.id);
  }
}
