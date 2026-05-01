import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { AppearanceArtifactImporterContract } from './domain/contracts/appearance-artifact-importer.contract';
import { AppearanceExtensionPackageInstallerContract } from './domain/contracts/appearance-extension-package-installer.contract';
import { AppearanceIconResolverContract } from './domain/contracts/appearance-icon-resolver.contract';
import { AppearanceInstalledAssetHydratorContract } from './domain/contracts/appearance-installed-asset-hydrator.contract';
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
import { AppearanceIconThemeSafetyService } from './domain/services/appearance-icon-theme-safety.service';
import { AppearanceService } from './domain/use-cases/appearance.service';
import { ApplyIconThemeUseCase } from './domain/use-cases/apply-icon-theme.use-case';
import { ApplyThemeUseCase } from './domain/use-cases/apply-theme.use-case';
import { CreateIconThemeUseCase } from './domain/use-cases/create-icon-theme.use-case';
import { CreateThemeUseCase } from './domain/use-cases/create-theme.use-case';
import { DeleteIconThemeUseCase } from './domain/use-cases/delete-icon-theme.use-case';
import { DeleteThemeUseCase } from './domain/use-cases/delete-theme.use-case';
import { ExportIconThemeUseCase } from './domain/use-cases/export-icon-theme.use-case';
import { ExportThemeUseCase } from './domain/use-cases/export-theme.use-case';
import { GetActiveAppearanceUseCase } from './domain/use-cases/get-active-appearance.use-case';
import { GetAppearanceSettingsUseCase } from './domain/use-cases/get-appearance-settings.use-case';
import { GetEffectiveColorThemeUseCase } from './domain/use-cases/get-effective-color-theme.use-case';
import { GetEffectiveIconThemeForSpaceUseCase } from './domain/use-cases/get-effective-icon-theme-for-space.use-case';
import { GetEffectiveProductIconThemeUseCase } from './domain/use-cases/get-effective-product-icon-theme.use-case';
import { ImportLocalAppearanceExtensionUseCase } from './domain/use-cases/import-local-appearance-extension.use-case';
import { ImportMarketplaceArtifactUseCase } from './domain/use-cases/import-marketplace-artifact.use-case';
import { InstallMarketplaceAppearanceExtensionUseCase } from './domain/use-cases/install-marketplace-appearance-extension.use-case';
import { ListAvailableColorThemesUseCase } from './domain/use-cases/list-available-color-themes.use-case';
import { ListAvailableIconThemesUseCase } from './domain/use-cases/list-available-icon-themes.use-case';
import { ListAvailableProductIconThemesUseCase } from './domain/use-cases/list-available-product-icon-themes.use-case';
import { ListIconThemesUseCase } from './domain/use-cases/list-icon-themes.use-case';
import { ListInstalledAppearanceExtensionsUseCase } from './domain/use-cases/list-installed-appearance-extensions.use-case';
import { ListMarketplaceAppearanceExtensionsUseCase } from './domain/use-cases/list-marketplace-appearance-extensions.use-case';
import { ListThemesUseCase } from './domain/use-cases/list-themes.use-case';
import { ResetAppearanceSettingsUseCase } from './domain/use-cases/reset-appearance-settings.use-case';
import { ResetIconThemeUseCase } from './domain/use-cases/reset-icon-theme.use-case';
import { ResetThemeUseCase } from './domain/use-cases/reset-theme.use-case';
import { ResolveIconUseCase } from './domain/use-cases/resolve-icon.use-case';
import { ResolveIconsUseCase } from './domain/use-cases/resolve-icons.use-case';
import { UpdateAppearanceSettingsUseCase } from './domain/use-cases/update-appearance-settings.use-case';
import { UpdateIconThemeUseCase } from './domain/use-cases/update-icon-theme.use-case';
import { UpdateThemeUseCase } from './domain/use-cases/update-theme.use-case';
import { UpdateWorkspacePreferencesUseCase } from './domain/use-cases/update-workspace-preferences.use-case';
import { UpsertInstalledAppearanceExtensionUseCase } from './domain/use-cases/upsert-installed-appearance-extension.use-case';
import { AppearanceFormatter } from './inbound/formatters/appearance.formatter';
import { AppearanceRouter } from './inbound/routers/appearance.router';
import { AppearanceExtensionFilesystemAdapter } from './outbound/adapters/appearance-extension-filesystem.adapter';
import { AppearanceInstalledAssetHydratorAdapter } from './outbound/adapters/appearance-installed-asset-hydrator.adapter';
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
    AppearanceIconThemeSafetyService,
    AppearanceExtensionPackageMapper,
    { provide: AppearanceExtensionPackageInstallerContract, useClass: AppearanceExtensionFilesystemAdapter },
    { provide: AppearanceInstalledAssetHydratorContract, useClass: AppearanceInstalledAssetHydratorAdapter },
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
    ListThemesUseCase,
    ListIconThemesUseCase,
    ListInstalledAppearanceExtensionsUseCase,
    ListMarketplaceAppearanceExtensionsUseCase,
    UpsertInstalledAppearanceExtensionUseCase,
    ListAvailableIconThemesUseCase,
    ListAvailableColorThemesUseCase,
    ListAvailableProductIconThemesUseCase,
    GetActiveAppearanceUseCase,
    ApplyThemeUseCase,
    ResetThemeUseCase,
    ApplyIconThemeUseCase,
    ResetIconThemeUseCase,
    CreateThemeUseCase,
    UpdateThemeUseCase,
    DeleteThemeUseCase,
    CreateIconThemeUseCase,
    UpdateIconThemeUseCase,
    DeleteIconThemeUseCase,
    UpdateWorkspacePreferencesUseCase,
    GetAppearanceSettingsUseCase,
    UpdateAppearanceSettingsUseCase,
    ResetAppearanceSettingsUseCase,
    GetEffectiveIconThemeForSpaceUseCase,
    GetEffectiveColorThemeUseCase,
    GetEffectiveProductIconThemeUseCase,
    ResolveIconUseCase,
    ResolveIconsUseCase,
    ExportThemeUseCase,
    ExportIconThemeUseCase,
    ImportMarketplaceArtifactUseCase,
    ImportLocalAppearanceExtensionUseCase,
    InstallMarketplaceAppearanceExtensionUseCase,
    AppearanceService,
    { provide: AppearanceArtifactImporterContract, useExisting: AppearanceService },
    { provide: AppearanceIconResolverContract, useExisting: AppearanceService },
    { provide: AppearanceRegistryContract, useExisting: AppearanceService },
    { provide: AppearanceResolverContract, useExisting: AppearanceService },
  ],
  exports: [AppearanceArtifactImporterContract, AppearanceIconResolverContract, AppearanceRegistryContract, AppearanceResolverContract],
})
export class AppearanceModule {}
