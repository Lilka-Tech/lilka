import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MarketplaceAppearanceIconEntity } from './domain/entities/marketplace-appearance-icon.entity';
import { MarketplaceAppearanceThemeEntity } from './domain/entities/marketplace-appearance-theme.entity';
import { MarketplaceAppearanceRepository } from './domain/repositories/marketplace-appearance.repository';
import { GetAppearanceIconUseCase } from './domain/use-cases/get-appearance-icon.use-case';
import { GetAppearanceThemeUseCase } from './domain/use-cases/get-appearance-theme.use-case';
import { PublishAppearanceIconUseCase } from './domain/use-cases/publish-appearance-icon.use-case';
import { PublishAppearanceThemeUseCase } from './domain/use-cases/publish-appearance-theme.use-case';
import { AppearanceIconController } from './inbound/controllers/appearance-icon.controller';
import { AppearanceThemeController } from './inbound/controllers/appearance-theme.controller';
import { TypeOrmMarketplaceAppearanceRepository } from './outbound/adapters/typeorm-marketplace-appearance.repository';

@Module({
  imports: [TypeOrmModule.forFeature([MarketplaceAppearanceThemeEntity, MarketplaceAppearanceIconEntity])],
  controllers: [AppearanceThemeController, AppearanceIconController],
  providers: [
    PublishAppearanceThemeUseCase,
    GetAppearanceThemeUseCase,
    PublishAppearanceIconUseCase,
    GetAppearanceIconUseCase,
    {
      provide: MarketplaceAppearanceRepository,
      useClass: TypeOrmMarketplaceAppearanceRepository,
    },
  ],
  exports: [PublishAppearanceThemeUseCase, GetAppearanceThemeUseCase, PublishAppearanceIconUseCase, GetAppearanceIconUseCase],
})
export class AppearanceModule {}
