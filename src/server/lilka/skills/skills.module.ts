import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MarketplaceInstallationEntity } from '@/server/lilka/marketplace-catalog/domain/marketplace-installation.entity';
import { SecretsModule } from '@/server/lilka/secrets/secrets.module';
import { SkillExecutionContract } from './domain/contracts/skill-execution.contract';
import { SkillFilesystemContract } from './domain/contracts/skill-filesystem.contract';
import { SkillEntity } from './domain/entities/skill.entity';
import { SkillFileEntity } from './domain/entities/skill-file.entity';
import { SkillGroupEntity } from './domain/entities/skill-group.entity';
import { SkillPackageRevisionEntity } from './domain/entities/skill-package-revision.entity';
import { SkillRepository } from './domain/repositories/skill.repository';
import { SkillFileRepository } from './domain/repositories/skill-file.repository';
import { SkillGroupRepository } from './domain/repositories/skill-group.repository';
import { RemoteSkillImportService } from './domain/services/remote-skill-import.service';
import { SKILL_CATALOG_SOURCE, SkillCatalogService } from './domain/services/skill-catalog.service';
import { SkillCliService } from './domain/services/skill-cli.service';
import { SkillFileSyncService } from './domain/services/skill-file-sync.service';
import { SkillGroupService } from './domain/services/skill-group.service';
import { SkillMutationService } from './domain/services/skill-mutation.service';
import { SkillScriptService } from './domain/services/skill-script.service';
import { SkillValidatorService } from './domain/services/skill-validator.service';
import { CloneSkillToProjectUseCase } from './domain/use-cases/clone-skill-to-project.use-case';
import { CreateSkillUseCase } from './domain/use-cases/create-skill.use-case';
import { CreateSkillFileUseCase } from './domain/use-cases/create-skill-file.use-case';
import { DeleteSkillUseCase } from './domain/use-cases/delete-skill.use-case';
import { DeleteSkillFileUseCase } from './domain/use-cases/delete-skill-file.use-case';
import { DeleteSkillWithFileUseCase } from './domain/use-cases/delete-skill-with-file.use-case';
import { ExecuteSkillCatalogScriptUseCase } from './domain/use-cases/execute-skill-catalog-script.use-case';
import { ExecuteSkillScriptUseCase } from './domain/use-cases/execute-skill-script.use-case';
import { FindOnlineSkillsUseCase } from './domain/use-cases/find-online-skills.use-case';
import { GetSkillScriptsUseCase } from './domain/use-cases/get-skill-scripts.use-case';
import { InstallCatalogSkillUseCase } from './domain/use-cases/install-catalog-skill.use-case';
import { InstallSkillUseCase } from './domain/use-cases/install-skill.use-case';
import { QuerySkillByIdUseCase } from './domain/use-cases/query-skill-by-id.use-case';
import { QuerySkillByNameUseCase } from './domain/use-cases/query-skill-by-name.use-case';
import { QuerySkillFilesUseCase } from './domain/use-cases/query-skill-files.use-case';
import { QuerySkillUsagesUseCase } from './domain/use-cases/query-skill-usages.use-case';
import { QuerySkillsUseCase } from './domain/use-cases/query-skills.use-case';
import { QuerySkillsByIdsUseCase } from './domain/use-cases/query-skills-by-ids.use-case';
import { ReadSkillCatalogFileUseCase } from './domain/use-cases/read-skill-catalog-file.use-case';
import { SearchSkillCatalogUseCase } from './domain/use-cases/search-skill-catalog.use-case';
import { UpdateSkillUseCase } from './domain/use-cases/update-skill.use-case';
import { UpdateSkillFileUseCase } from './domain/use-cases/update-skill-file.use-case';
import { SkillRouter } from './inbound/routers/skill.router';
import { SkillGroupRouter } from './inbound/routers/skill-group.router';
import { HuggingFaceSkillCatalogSourceAdapter } from './outbound/adapters/catalog/hugging-face-skill-catalog-source.adapter';
import { InstalledSkillCatalogSourceAdapter } from './outbound/adapters/catalog/installed-skill-catalog-source.adapter';
import { LilkaMarketplaceCatalogSourceAdapter } from './outbound/adapters/catalog/lilka-marketplace-catalog-source.adapter';
import { LilkaMarketplaceMetadataVerifier } from './outbound/adapters/catalog/lilka-marketplace-metadata.verifier';
import { SkillRegistryCatalogSourceAdapter } from './outbound/adapters/catalog/skill-registry-catalog-source.adapter';
import { SkillsShCatalogSourceAdapter } from './outbound/adapters/catalog/skills-sh-catalog-source.adapter';
import { SkillsRegistry } from './outbound/adapters/skill.registry';
import { SkillRepositoryAdapter } from './outbound/adapters/skill.repository.adapter';
import { SkillBashAdapter } from './outbound/adapters/skill-bash.adapter';
import { SkillFileRepositoryAdapter } from './outbound/adapters/skill-file.repository.adapter';
import { SkillFilesystemAdapter } from './outbound/adapters/skill-filesystem.adapter';
import { SkillFrontmatterParser } from './outbound/adapters/skill-frontmatter.parser';
import { SkillGroupRepositoryAdapter } from './outbound/adapters/skill-group.repository.adapter';
import { CoreSkillsSeed } from './outbound/seed/core-skills.seed';
import { SkillInstallationOriginMigration } from './outbound/seed/skill-installation-origin.migration';
import { SkillScopeUniquenessMigration } from './outbound/seed/skill-scope-uniqueness.migration';

@Module({
  imports: [
    SecretsModule,
    TypeOrmModule.forFeature([MarketplaceInstallationEntity, SkillEntity, SkillFileEntity, SkillGroupEntity, SkillPackageRevisionEntity]),
  ],
  providers: [
    SkillMutationService,
    SkillGroupService,
    SkillRouter,
    SkillGroupRouter,
    { provide: SkillRepository, useClass: SkillRepositoryAdapter },
    { provide: SkillFileRepository, useClass: SkillFileRepositoryAdapter },
    { provide: SkillGroupRepository, useClass: SkillGroupRepositoryAdapter },
    SkillCliService,
    SkillFilesystemAdapter,
    SkillFileSyncService,
    SkillValidatorService,
    SkillCatalogService,
    RemoteSkillImportService,
    SkillScriptService,
    SkillFrontmatterParser,
    SkillsRegistry,
    SkillBashAdapter,
    QuerySkillsUseCase,
    QuerySkillByIdUseCase,
    QuerySkillsByIdsUseCase,
    QuerySkillByNameUseCase,
    CreateSkillUseCase,
    CloneSkillToProjectUseCase,
    UpdateSkillUseCase,
    DeleteSkillUseCase,
    DeleteSkillWithFileUseCase,
    FindOnlineSkillsUseCase,
    InstallSkillUseCase,
    SearchSkillCatalogUseCase,
    ReadSkillCatalogFileUseCase,
    InstallCatalogSkillUseCase,
    ExecuteSkillCatalogScriptUseCase,
    QuerySkillFilesUseCase,
    QuerySkillUsagesUseCase,
    CreateSkillFileUseCase,
    UpdateSkillFileUseCase,
    DeleteSkillFileUseCase,
    GetSkillScriptsUseCase,
    ExecuteSkillScriptUseCase,
    InstalledSkillCatalogSourceAdapter,
    LilkaMarketplaceCatalogSourceAdapter,
    LilkaMarketplaceMetadataVerifier,
    SkillRegistryCatalogSourceAdapter,
    SkillsShCatalogSourceAdapter,
    HuggingFaceSkillCatalogSourceAdapter,
    CoreSkillsSeed,
    SkillInstallationOriginMigration,
    SkillScopeUniquenessMigration,
    {
      provide: SKILL_CATALOG_SOURCE,
      useFactory: (installed: InstalledSkillCatalogSourceAdapter, marketplace: LilkaMarketplaceCatalogSourceAdapter) => [installed, marketplace],
      inject: [InstalledSkillCatalogSourceAdapter, LilkaMarketplaceCatalogSourceAdapter],
    },
    {
      provide: SkillExecutionContract,
      useClass: SkillBashAdapter,
    },
    {
      provide: SkillFilesystemContract,
      useClass: SkillFilesystemAdapter,
    },
  ],
  exports: [
    QuerySkillByNameUseCase,
    SkillGroupService,
    QuerySkillsUseCase,
    QuerySkillByIdUseCase,
    CreateSkillUseCase,
    CloneSkillToProjectUseCase,
    CreateSkillFileUseCase,
    UpdateSkillUseCase,
    DeleteSkillWithFileUseCase,
    SearchSkillCatalogUseCase,
    ReadSkillCatalogFileUseCase,
    ExecuteSkillCatalogScriptUseCase,
    UpdateSkillFileUseCase,
    SkillRepository,
    SkillFileRepository,
    SkillFileSyncService,
    SkillScriptService,
    SkillValidatorService,
    SkillMutationService,
    LilkaMarketplaceMetadataVerifier,
  ],
})
export class SkillsModule {}
