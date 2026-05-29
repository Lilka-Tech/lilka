import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersModule } from '../users/users.module';
import type { SkillSourceContract } from './domain/contracts/skill-source.contract';
import { SKILL_SOURCES } from './domain/contracts/skill-sources.token';
import { SkillCatalogEntryEntity } from './domain/entities/skill-catalog-entry.entity';
import { SkillCatalogRepository } from './domain/repositories/skill-catalog.repository';
import { DownloadSkillUseCase } from './domain/use-cases/download-skill.use-case';
import { PublishSkillUseCase } from './domain/use-cases/publish-skill.use-case';
import { SearchSkillCatalogUseCase } from './domain/use-cases/search-skill-catalog.use-case';
import { SkillCatalogRouter } from './inbound/routers/skill-catalog.router';
import { HuggingFaceSourceAdapter } from './outbound/adapters/huggingface-source.adapter';
import { SkillRegistrySourceAdapter } from './outbound/adapters/skillregistry-source.adapter';
import { SkillsShSourceAdapter } from './outbound/adapters/skills-sh-source.adapter';
import { TypeOrmSkillCatalogRepository } from './outbound/adapters/typeorm-skill-catalog.repository';

@Module({
  imports: [TypeOrmModule.forFeature([SkillCatalogEntryEntity]), UsersModule],
  providers: [
    SkillCatalogRouter,
    { provide: SkillCatalogRepository, useClass: TypeOrmSkillCatalogRepository },
    SearchSkillCatalogUseCase,
    PublishSkillUseCase,
    DownloadSkillUseCase,
    SkillsShSourceAdapter,
    HuggingFaceSourceAdapter,
    SkillRegistrySourceAdapter,
    {
      provide: SKILL_SOURCES,
      useFactory: (sh: SkillsShSourceAdapter, hf: HuggingFaceSourceAdapter, sr: SkillRegistrySourceAdapter): SkillSourceContract[] => [sh, hf, sr],
      inject: [SkillsShSourceAdapter, HuggingFaceSourceAdapter, SkillRegistrySourceAdapter],
    },
  ],
  exports: [SearchSkillCatalogUseCase, DownloadSkillUseCase, PublishSkillUseCase],
})
export class SkillCatalogModule {}
