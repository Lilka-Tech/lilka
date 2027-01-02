import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MarketplaceCatalogService } from '@/server/lilka/marketplace-catalog/application/marketplace-catalog.service';
import { IconsModule } from '../icons/icons.module';
import { PluginsModule } from '../plugins/plugins.module';
import { SkillsModule } from '../skills/skills.module';
import { ThemesModule } from '../themes/themes.module';
import { FreeGitPublicationService } from './application/free-git-publication.service';
import { GhGithubClient } from './application/gh-github.client';
import { OpenVsxAppearanceService } from './application/openvsx-appearance.service';
import { MarketplaceInstallationEntity } from './domain/marketplace-installation.entity';
import { MarketplaceCatalogRouter } from './inbound/marketplace-catalog.router';
import { OpenVsxAppearanceAdapter } from './outbound/adapters/openvsx-appearance.adapter';
import { VscodeIconConverter } from './outbound/mappers/vscode-icon.converter';
import { VscodeThemeConverter } from './outbound/mappers/vscode-theme.converter';

@Module({
  imports: [TypeOrmModule.forFeature([MarketplaceInstallationEntity]), SkillsModule, PluginsModule, ThemesModule, IconsModule],
  providers: [
    GhGithubClient,
    FreeGitPublicationService,
    MarketplaceCatalogService,
    VscodeThemeConverter,
    VscodeIconConverter,
    OpenVsxAppearanceAdapter,
    OpenVsxAppearanceService,
    MarketplaceCatalogRouter,
  ],
})
export class MarketplaceCatalogModule {}
