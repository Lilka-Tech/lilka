import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MarketplaceCatalogService } from '@/server/lilka/marketplace-catalog/application/marketplace-catalog.service';
import { PluginsModule } from '../plugins/plugins.module';
import { SkillsModule } from '../skills/skills.module';
import { MarketplaceInstallationEntity } from './domain/marketplace-installation.entity';
import { MarketplaceCatalogRouter } from './inbound/marketplace-catalog.router';
import { MarketplaceInstallationMigrationSeed } from './outbound/marketplace-installation-migration.seed';

@Module({
  imports: [TypeOrmModule.forFeature([MarketplaceInstallationEntity]), SkillsModule, PluginsModule],
  providers: [MarketplaceCatalogService, MarketplaceCatalogRouter, MarketplaceInstallationMigrationSeed],
})
export class MarketplaceCatalogModule {}
