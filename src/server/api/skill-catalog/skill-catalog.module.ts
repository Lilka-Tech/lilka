import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { CatalogPublishingModule } from '../catalog-publishing/catalog-publishing.module';
import { UserAccountsModule } from '../users/user-accounts.module';
import { MarketplaceModule } from '../marketplace/marketplace.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import type { SkillSourceContract } from './domain/contracts/skill-source.contract';
import { SKILL_SOURCES } from './domain/contracts/skill-sources.token';
import { SkillCatalogEntryEntity } from './domain/entities/skill-catalog-entry.entity';
import { SkillCatalogRepository } from './domain/repositories/skill-catalog.repository';
import { CountPublishedSkillsByPublisherUseCase } from './domain/use-cases/count-published-skills-by-publisher.use-case';
import { DownloadSkillUseCase } from './domain/use-cases/download-skill.use-case';
import { PublishSkillUseCase } from './domain/use-cases/publish-skill.use-case';
import { SearchSkillCatalogUseCase } from './domain/use-cases/search-skill-catalog.use-case';
import { SkillCatalogRouter } from './inbound/routers/skill-catalog.router';
import { HuggingFaceSourceAdapter } from './outbound/adapters/huggingface-source.adapter';
import { SkillRegistrySourceAdapter } from './outbound/adapters/skillregistry-source.adapter';
import { SkillsShSourceAdapter } from './outbound/adapters/skills-sh-source.adapter';
import { TypeOrmSkillCatalogRepository } from './outbound/adapters/typeorm-skill-catalog.repository';
import { GithubSkillContentHelper } from './outbound/helpers/github-skill-content.helper';
import { SkillCatalogSeed } from './outbound/seed/skill-catalog.seed';

@Module({
  imports: [GlobalModule, CatalogPublishingModule, TypeOrmModule.forFeature([SkillCatalogEntryEntity]), UserAccountsModule, MarketplaceModule, TenancyModule],
  providers: [
    SkillCatalogRouter,
    SkillCatalogSeed,
    { provide: SkillCatalogRepository, useClass: TypeOrmSkillCatalogRepository },
    SearchSkillCatalogUseCase,
    CountPublishedSkillsByPublisherUseCase,
    PublishSkillUseCase,
    DownloadSkillUseCase,
    GithubSkillContentHelper,
    SkillsShSourceAdapter,
    HuggingFaceSourceAdapter,
    SkillRegistrySourceAdapter,
    {
      provide: SKILL_SOURCES,
      useFactory: (sh: SkillsShSourceAdapter, hf: HuggingFaceSourceAdapter, sr: SkillRegistrySourceAdapter): SkillSourceContract[] => [sh, hf, sr],
      inject: [SkillsShSourceAdapter, HuggingFaceSourceAdapter, SkillRegistrySourceAdapter],
    },
  ],
  exports: [CountPublishedSkillsByPublisherUseCase],
})
export class SkillCatalogModule {}
