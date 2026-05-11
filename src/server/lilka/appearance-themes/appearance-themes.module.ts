import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppearanceThemeMarketplaceContract } from './domain/contracts/appearance-theme-marketplace.contract';
import { AppearanceThemeEntity } from './domain/entities/appearance-theme.entity';
import { AppearanceThemeRepository } from './domain/repositories/appearance-theme.repository';
import { ActivateAppearanceThemeUseCase } from './domain/use-cases/activate-appearance-theme.use-case';
import { DeleteAppearanceThemeUseCase } from './domain/use-cases/delete-appearance-theme.use-case';
import { InstallMarketplaceAppearanceThemeUseCase } from './domain/use-cases/install-marketplace-appearance-theme.use-case';
import { PublishMarketplaceAppearanceThemeUseCase } from './domain/use-cases/publish-marketplace-appearance-theme.use-case';
import { QueryActiveAppearanceThemeUseCase } from './domain/use-cases/query-active-appearance-theme.use-case';
import { QueryAppearanceThemesUseCase } from './domain/use-cases/query-appearance-themes.use-case';
import { AppearanceThemeRouter } from './inbound/routers/appearance-theme.router';
import { AppearanceThemeMarketplaceAdapter } from './outbound/adapters/appearance-theme-marketplace.adapter';
import { AppearanceThemeMarketplaceMapper } from './outbound/mappers/appearance-theme-marketplace.mapper';
import { AppearanceThemeSeed } from './outbound/seed/appearance-theme.seed';
import { DefaultAppearanceThemeData } from './outbound/seed/default-appearance-theme.data';

@Module({
  imports: [TypeOrmModule.forFeature([AppearanceThemeEntity])],
  providers: [
    AppearanceThemeRouter,
    AppearanceThemeRepository,
    QueryAppearanceThemesUseCase,
    QueryActiveAppearanceThemeUseCase,
    InstallMarketplaceAppearanceThemeUseCase,
    PublishMarketplaceAppearanceThemeUseCase,
    ActivateAppearanceThemeUseCase,
    DeleteAppearanceThemeUseCase,
    AppearanceThemeMarketplaceMapper,
    DefaultAppearanceThemeData,
    AppearanceThemeSeed,
    {
      provide: AppearanceThemeMarketplaceContract,
      useClass: AppearanceThemeMarketplaceAdapter,
    },
  ],
})
export class AppearanceThemesModule {}
