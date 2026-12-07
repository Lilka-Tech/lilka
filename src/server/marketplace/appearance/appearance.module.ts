import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserAccountsModule } from '@/server/api/users/user-accounts.module';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { CatalogPublishingModule } from '../catalog-publishing/catalog-publishing.module';
import { MarketplaceAppearanceIconEntity } from './domain/entities/marketplace-appearance-icon.entity';
import { MarketplaceAppearanceThemeEntity } from './domain/entities/marketplace-appearance-theme.entity';
import { MarketplaceAppearanceRepository } from './domain/repositories/marketplace-appearance.repository';
import { BrowseAppearanceCatalogUseCase } from './domain/use-cases/browse-appearance-catalog.use-case';
import { GetAppearanceIconUseCase } from './domain/use-cases/get-appearance-icon.use-case';
import { GetAppearanceThemeUseCase } from './domain/use-cases/get-appearance-theme.use-case';
import { PublishAppearanceIconUseCase } from './domain/use-cases/publish-appearance-icon.use-case';
import { PublishAppearanceThemeUseCase } from './domain/use-cases/publish-appearance-theme.use-case';
import { AppearanceRouter } from './inbound/routers/appearance.router';
import { TypeOrmMarketplaceAppearanceRepository } from './outbound/adapters/typeorm-marketplace-appearance.repository';

@Module({
  imports: [
    GlobalModule,
    CatalogPublishingModule,
    UserAccountsModule,
    TypeOrmModule.forFeature([MarketplaceAppearanceThemeEntity, MarketplaceAppearanceIconEntity]),
  ],
  providers: [
    AppearanceRouter,
    BrowseAppearanceCatalogUseCase,
    PublishAppearanceThemeUseCase,
    GetAppearanceThemeUseCase,
    PublishAppearanceIconUseCase,
    GetAppearanceIconUseCase,
    { provide: MarketplaceAppearanceRepository, useClass: TypeOrmMarketplaceAppearanceRepository },
  ],
})
export class AppearanceModule {}
