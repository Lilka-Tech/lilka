import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppearanceSourceContract } from './domain/contracts/appearance-source.contract';
import { MarketplaceAppearanceIconEntity } from './domain/entities/marketplace-appearance-icon.entity';
import { MarketplaceAppearanceThemeEntity } from './domain/entities/marketplace-appearance-theme.entity';
import { MarketplaceAppearanceRepository } from './domain/repositories/marketplace-appearance.repository';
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
  imports: [TypeOrmModule.forFeature([MarketplaceAppearanceThemeEntity, MarketplaceAppearanceIconEntity])],
  providers: [
    AppearanceRouter,
    AppearanceSeed,
    PublishAppearanceThemeUseCase,
    GetAppearanceThemeUseCase,
    PublishAppearanceIconUseCase,
    GetAppearanceIconUseCase,
    VscodeThemeConverter,
    VscodeIconConverter,
    { provide: MarketplaceAppearanceRepository, useClass: TypeOrmMarketplaceAppearanceRepository },
    { provide: AppearanceSourceContract, useClass: OpenVsxSourceAdapter },
  ],
  exports: [PublishAppearanceThemeUseCase, GetAppearanceThemeUseCase, PublishAppearanceIconUseCase, GetAppearanceIconUseCase],
})
export class AppearanceModule {}
