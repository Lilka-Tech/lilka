import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { ActivateAppearanceIconUseCase } from '../../domain/use-cases/activate-appearance-icon.use-case';
import { DeleteAppearanceIconUseCase } from '../../domain/use-cases/delete-appearance-icon.use-case';
import { InstallMarketplaceAppearanceIconUseCase } from '../../domain/use-cases/install-marketplace-appearance-icon.use-case';
import { PublishMarketplaceAppearanceIconUseCase } from '../../domain/use-cases/publish-marketplace-appearance-icon.use-case';
import { QueryActiveAppearanceIconUseCase } from '../../domain/use-cases/query-active-appearance-icon.use-case';
import { QueryAppearanceIconsUseCase } from '../../domain/use-cases/query-appearance-icons.use-case';
import { ResolveAppearanceIconsUseCase } from '../../domain/use-cases/resolve-appearance-icons.use-case';
import {
  AppearanceIconIdInput,
  AppearanceIconIdInputSchema,
  AppearanceIconListResponseSchema,
  AppearanceIconResponseSchema,
  DeleteAppearanceIconResponseSchema,
  InstallMarketplaceAppearanceIconInput,
  InstallMarketplaceAppearanceIconInputSchema,
  MarketplaceAppearanceIconListResponseSchema,
  PublishMarketplaceAppearanceIconInput,
  PublishMarketplaceAppearanceIconInputSchema,
  ResolveAppearanceIconsInput,
  ResolveAppearanceIconsInputSchema,
  ResolvedAppearanceIconListResponseSchema,
  SearchMarketplaceAppearanceIconsInput,
  SearchMarketplaceAppearanceIconsInputSchema,
} from '../dtos/appearance-icon.dto';

@Router({ alias: 'appearanceIconRouter' })
export class AppearanceIconRouter {
  constructor(
    private readonly queryAppearanceIconsUseCase: QueryAppearanceIconsUseCase,
    private readonly queryActiveAppearanceIconUseCase: QueryActiveAppearanceIconUseCase,
    private readonly installMarketplaceAppearanceIconUseCase: InstallMarketplaceAppearanceIconUseCase,
    private readonly publishMarketplaceAppearanceIconUseCase: PublishMarketplaceAppearanceIconUseCase,
    private readonly activateAppearanceIconUseCase: ActivateAppearanceIconUseCase,
    private readonly deleteAppearanceIconUseCase: DeleteAppearanceIconUseCase,
    private readonly resolveAppearanceIconsUseCase: ResolveAppearanceIconsUseCase,
  ) {}

  @Query({ output: AppearanceIconListResponseSchema })
  async queryAppearanceIcons() {
    return this.queryAppearanceIconsUseCase.execute();
  }

  @Query({ output: AppearanceIconResponseSchema })
  async queryActiveAppearanceIcon() {
    return this.queryActiveAppearanceIconUseCase.execute();
  }

  @Mutation({ input: InstallMarketplaceAppearanceIconInputSchema, output: AppearanceIconResponseSchema })
  async installMarketplaceAppearanceIcon(@Input() input: InstallMarketplaceAppearanceIconInput) {
    return this.installMarketplaceAppearanceIconUseCase.execute(input);
  }

  @Mutation({ input: PublishMarketplaceAppearanceIconInputSchema, output: AppearanceIconResponseSchema })
  async publishMarketplaceAppearanceIcon(@Input() input: PublishMarketplaceAppearanceIconInput) {
    return this.publishMarketplaceAppearanceIconUseCase.execute(input.id);
  }

  @Mutation({ input: AppearanceIconIdInputSchema, output: AppearanceIconResponseSchema })
  async activateAppearanceIcon(@Input() input: AppearanceIconIdInput) {
    return this.activateAppearanceIconUseCase.execute(input.id);
  }

  @Mutation({ input: AppearanceIconIdInputSchema, output: DeleteAppearanceIconResponseSchema })
  async deleteAppearanceIcon(@Input() input: AppearanceIconIdInput) {
    return this.deleteAppearanceIconUseCase.execute(input.id);
  }

  @Query({ input: ResolveAppearanceIconsInputSchema, output: ResolvedAppearanceIconListResponseSchema })
  async resolveAppearanceIcons(@Input() input: ResolveAppearanceIconsInput) {
    return this.resolveAppearanceIconsUseCase.execute(input);
  }
}
