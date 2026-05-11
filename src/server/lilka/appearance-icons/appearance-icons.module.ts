import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppearanceIconMarketplaceContract } from './domain/contracts/appearance-icon-marketplace.contract';
import { AppearanceIconEntity } from './domain/entities/appearance-icon.entity';
import { AppearanceIconRepository } from './domain/repositories/appearance-icon.repository';
import { ActivateAppearanceIconUseCase } from './domain/use-cases/activate-appearance-icon.use-case';
import { DeleteAppearanceIconUseCase } from './domain/use-cases/delete-appearance-icon.use-case';
import { InstallMarketplaceAppearanceIconUseCase } from './domain/use-cases/install-marketplace-appearance-icon.use-case';
import { PublishMarketplaceAppearanceIconUseCase } from './domain/use-cases/publish-marketplace-appearance-icon.use-case';
import { QueryActiveAppearanceIconUseCase } from './domain/use-cases/query-active-appearance-icon.use-case';
import { QueryAppearanceIconsUseCase } from './domain/use-cases/query-appearance-icons.use-case';
import { ResolveAppearanceIconsUseCase } from './domain/use-cases/resolve-appearance-icons.use-case';
import { AppearanceIconRouter } from './inbound/routers/appearance-icon.router';
import { AppearanceIconMarketplaceAdapter } from './outbound/adapters/appearance-icon-marketplace.adapter';
import { AppearanceIconMarketplaceMapper } from './outbound/mappers/appearance-icon-marketplace.mapper';
import { AppearanceIconSeed } from './outbound/seed/appearance-icon.seed';
import { DefaultAppearanceIconData } from './outbound/seed/default-appearance-icon.data';

@Module({
  imports: [TypeOrmModule.forFeature([AppearanceIconEntity])],
  providers: [
    AppearanceIconRouter,
    AppearanceIconRepository,
    QueryAppearanceIconsUseCase,
    QueryActiveAppearanceIconUseCase,
    InstallMarketplaceAppearanceIconUseCase,
    PublishMarketplaceAppearanceIconUseCase,
    ActivateAppearanceIconUseCase,
    DeleteAppearanceIconUseCase,
    ResolveAppearanceIconsUseCase,
    AppearanceIconMarketplaceMapper,
    DefaultAppearanceIconData,
    AppearanceIconSeed,
    {
      provide: AppearanceIconMarketplaceContract,
      useClass: AppearanceIconMarketplaceAdapter,
    },
  ],
})
export class AppearanceIconsModule {}
