import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PluginsModule } from '../plugins/plugins.module';
import { SkillsModule } from '../skills/skills.module';
import { MarketplaceCatalogService } from './domain/marketplace-catalog.service';
import { MarketplaceInstallationEntity } from './domain/marketplace-installation.entity';
import { MarketplaceCatalogRouter } from './inbound/marketplace-catalog.router';
import { MarketplaceInstallationMigrationSeed } from './outbound/marketplace-installation-migration.seed';

@Module({
  imports: [TypeOrmModule.forFeature([MarketplaceInstallationEntity]), SkillsModule, PluginsModule],
  providers: [MarketplaceCatalogService, MarketplaceCatalogRouter, MarketplaceInstallationMigrationSeed],
})
export class MarketplaceCatalogModule {}
