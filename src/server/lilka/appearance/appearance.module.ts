import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { AppearanceArtifactImporterContract } from './domain/contracts/appearance-artifact-importer.contract';
import { AppearanceExtensionPackageInstallerContract } from './domain/contracts/appearance-extension-package-installer.contract';
import { AppearanceIconResolverContract } from './domain/contracts/appearance-icon-resolver.contract';
import { AppearanceMarketplaceCatalogContract } from './domain/contracts/appearance-marketplace-catalog.contract';
import { AppearanceRegistryContract } from './domain/contracts/appearance-registry.contract';
import { AppearanceResolverContract } from './domain/contracts/appearance-resolver.contract';
import { AppearanceExtensionEntity } from './domain/entities/appearance-extension.entity';
import { AppearanceIconThemeEntity } from './domain/entities/appearance-icon-theme.entity';
import { AppearancePreferenceEntity } from './domain/entities/appearance-preference.entity';
import { AppearanceThemeEntity } from './domain/entities/appearance-theme.entity';
import { AppearanceRepository } from './domain/repositories/appearance.repository';
import { AppearanceBuiltInRegistryService } from './domain/services/appearance-built-in-registry.service';
import { AppearanceColorThemeResolverService } from './domain/services/appearance-color-theme-resolver.service';
import { AppearanceIconThemeResolverService } from './domain/services/appearance-icon-theme-resolver.service';
import { AppearanceService } from './domain/use-cases/appearance.service';
import { AppearanceFormatter } from './inbound/formatters/appearance.formatter';
import { AppearanceRouter } from './inbound/routers/appearance.router';
import { AppearanceExtensionFilesystemAdapter } from './outbound/adapters/appearance-extension-filesystem.adapter';
import { CompositeAppearanceMarketplaceCatalogAdapter } from './outbound/adapters/composite-appearance-marketplace-catalog.adapter';
import { LilkaMarketplaceAppearanceCatalogAdapter } from './outbound/adapters/lilka-marketplace-appearance-catalog.adapter';
import { LocalAppearanceMarketplaceCatalogAdapter } from './outbound/adapters/local-appearance-marketplace-catalog.adapter';
import { OpenVsxAppearanceMarketplaceCatalogAdapter } from './outbound/adapters/open-vsx-appearance-marketplace-catalog.adapter';
import { AppearanceExtensionPackageMapper } from './outbound/mappers/appearance-extension-package.mapper';

@Module({
  imports: [TypeOrmModule.forFeature([AppearanceThemeEntity, AppearanceIconThemeEntity, AppearanceExtensionEntity, AppearancePreferenceEntity])],
  providers: [
    AppearanceRouter,
    AppearanceFormatter,
    AppearanceRepository,
    AppearanceBuiltInRegistryService,
    AppearanceColorThemeResolverService,
    AppearanceIconThemeResolverService,
    AppearanceExtensionPackageMapper,
    { provide: AppearanceExtensionPackageInstallerContract, useClass: AppearanceExtensionFilesystemAdapter },
    LocalAppearanceMarketplaceCatalogAdapter,
    OpenVsxAppearanceMarketplaceCatalogAdapter,
    LilkaMarketplaceAppearanceCatalogAdapter,
    {
      provide: AppearanceMarketplaceCatalogContract,
      useFactory: (
        local: LocalAppearanceMarketplaceCatalogAdapter,
        openVsx: OpenVsxAppearanceMarketplaceCatalogAdapter,
        lilkaMarketplace: LilkaMarketplaceAppearanceCatalogAdapter,
        logger: PinoLogger,
      ) => new CompositeAppearanceMarketplaceCatalogAdapter([local, openVsx, lilkaMarketplace], logger),
      inject: [LocalAppearanceMarketplaceCatalogAdapter, OpenVsxAppearanceMarketplaceCatalogAdapter, LilkaMarketplaceAppearanceCatalogAdapter, PinoLogger],
    },
    AppearanceService,
    { provide: AppearanceArtifactImporterContract, useExisting: AppearanceService },
    { provide: AppearanceIconResolverContract, useExisting: AppearanceService },
    { provide: AppearanceRegistryContract, useExisting: AppearanceService },
    { provide: AppearanceResolverContract, useExisting: AppearanceService },
  ],
  exports: [AppearanceArtifactImporterContract, AppearanceIconResolverContract, AppearanceRegistryContract, AppearanceResolverContract],
})
export class AppearanceModule {}
