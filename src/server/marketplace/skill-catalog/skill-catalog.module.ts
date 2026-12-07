import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenancyModule } from '@/server/api/tenancy/tenancy.module';
import { UserAccountsModule } from '@/server/api/users/user-accounts.module';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { CatalogPublishingModule } from '../catalog-publishing/catalog-publishing.module';
import { MarketplaceModule } from '../marketplace/marketplace.module';
import { SkillMarketplaceAccessContract } from './domain/contracts/skill-marketplace-access.contract';
import { SkillCatalogEntryEntity } from './domain/entities/skill-catalog-entry.entity';
import { SkillCatalogRepository } from './domain/repositories/skill-catalog.repository';
import { CountPublishedSkillsByPublisherUseCase } from './domain/use-cases/count-published-skills-by-publisher.use-case';
import { DownloadSkillUseCase } from './domain/use-cases/download-skill.use-case';
import { PublishSkillUseCase } from './domain/use-cases/publish-skill.use-case';
import { SearchSkillCatalogUseCase } from './domain/use-cases/search-skill-catalog.use-case';
import { SkillCatalogRouter } from './inbound/routers/skill-catalog.router';
import { SkillMarketplaceAccessAdapter } from './outbound/adapters/skill-marketplace-access.adapter';
import { TypeOrmSkillCatalogRepository } from './outbound/adapters/typeorm-skill-catalog.repository';

@Module({
  imports: [GlobalModule, CatalogPublishingModule, TypeOrmModule.forFeature([SkillCatalogEntryEntity]), UserAccountsModule, MarketplaceModule, TenancyModule],
  providers: [
    SkillCatalogRouter,
    { provide: SkillCatalogRepository, useClass: TypeOrmSkillCatalogRepository },
    { provide: SkillMarketplaceAccessContract, useClass: SkillMarketplaceAccessAdapter },
    SearchSkillCatalogUseCase,
    CountPublishedSkillsByPublisherUseCase,
    PublishSkillUseCase,
    DownloadSkillUseCase,
  ],
  exports: [CountPublishedSkillsByPublisherUseCase],
})
export class SkillCatalogModule {}
