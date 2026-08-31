import { Module } from '@nestjs/common';
import { PluginsModule } from '../plugins/plugins.module';
import { SkillsModule } from '../skills/skills.module';
import { MarketplaceCatalogService } from './domain/marketplace-catalog.service';
import { MarketplaceCatalogRouter } from './inbound/marketplace-catalog.router';

@Module({
  imports: [SkillsModule, PluginsModule],
  providers: [MarketplaceCatalogService, MarketplaceCatalogRouter],
})
export class MarketplaceCatalogModule {}
