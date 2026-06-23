import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { CatalogPublishingModule } from '../catalog-publishing/catalog-publishing.module';
import { UserAccountsModule } from '../users/user-accounts.module';
import { AppearanceSourceContract } from './domain/contracts/appearance-source.contract';
import { MarketplaceAppearanceIconEntity } from './domain/entities/marketplace-appearance-icon.entity';
import { MarketplaceAppearanceThemeEntity } from './domain/entities/marketplace-appearance-theme.entity';
import { MarketplaceAppearanceRepository } from './domain/repositories/marketplace-appearance.repository';
import { BrowseAppearanceCatalogUseCase } from './domain/use-cases/browse-appearance-catalog.use-case';
import { GetAppearanceIconUseCase } from './domain/use-cases/get-appearance-icon.use-case';
import { GetAppearanceThemeUseCase } from './domain/use-cases/get-appearance-theme.use-case';
import { PublishAppearanceIconUseCase } from './domain/use-cases/publish-appearance-icon.use-case';
import { PublishAppearanceThemeUseCase } from './domain/use-cases/publish-appearance-theme.use-case';
import { AppearanceRouter } from './inbound/routers/appearance.router';
import { OpenVsxSourceAdapter } from './outbound/adapters/openvsx-source.adapter';
import { TypeOrmMarketplaceAppearanceRepository } from './outbound/adapters/typeorm-marketplace-appearance.repository';
import { VscodeIconConverter } from './outbound/mappers/vscode-icon.converter';
import { VscodeThemeConverter } from './outbound/mappers/vscode-theme.converter';
import { AppearanceSeed } from './outbound/seed/appearance.seed';

@Module({
  imports: [
    GlobalModule,
    CatalogPublishingModule,
    UserAccountsModule,
    TypeOrmModule.forFeature([MarketplaceAppearanceThemeEntity, MarketplaceAppearanceIconEntity]),
  ],
  providers: [
    AppearanceRouter,
    AppearanceSeed,
    BrowseAppearanceCatalogUseCase,
    PublishAppearanceThemeUseCase,
    GetAppearanceThemeUseCase,
    PublishAppearanceIconUseCase,
    GetAppearanceIconUseCase,
    VscodeThemeConverter,
    VscodeIconConverter,
    { provide: MarketplaceAppearanceRepository, useClass: TypeOrmMarketplaceAppearanceRepository },
    { provide: AppearanceSourceContract, useClass: OpenVsxSourceAdapter },
  ],
})
export class AppearanceModule {}
