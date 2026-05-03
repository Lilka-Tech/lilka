import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ToolsModule } from '../tools/tools.module';
import { EventPublisherContract } from './domain/contracts/event-publisher.contract';
import { SkillExecutionContract } from './domain/contracts/skill-execution.contract';
import { SkillFilesystemContract } from './domain/contracts/skill-filesystem.contract';
import { SkillServiceContract } from './domain/contracts/skill-service.contract';
import { SkillEntity } from './domain/entities/skill.entity';
import { SkillFileEntity } from './domain/entities/skill-file.entity';
import { SkillGroupEntity } from './domain/entities/skill-group.entity';
import { SkillRepository } from './domain/repositories/skill.repository';
import { SkillFileRepository } from './domain/repositories/skill-file.repository';
import { SkillGroupRepository } from './domain/repositories/skill-group.repository';
import { RemoteSkillImportService } from './domain/services/remote-skill-import.service';
import { SKILL_CATALOG_SOURCE, SkillCatalogService } from './domain/services/skill-catalog.service';
import { SkillCliService } from './domain/services/skill-cli.service';
import { SkillFileSyncService } from './domain/services/skill-file-sync.service';
import { SkillGroupService } from './domain/services/skill-group.service';
import { SkillScriptService } from './domain/services/skill-script.service';
import { SkillValidatorService } from './domain/services/skill-validator.service';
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
import { QuerySkillsUseCase } from './domain/use-cases/query-skills.use-case';
import { QuerySkillsByIdsUseCase } from './domain/use-cases/query-skills-by-ids.use-case';
import { ReadSkillCatalogFileUseCase } from './domain/use-cases/read-skill-catalog-file.use-case';
import { SearchSkillCatalogUseCase } from './domain/use-cases/search-skill-catalog.use-case';
import { UpdateSkillUseCase } from './domain/use-cases/update-skill.use-case';
import { UpdateSkillFileUseCase } from './domain/use-cases/update-skill-file.use-case';
import { SkillFormatter } from './inbound/formatters/skill.formatter';
import { SkillRouter } from './inbound/routers/skill.router';
import { SkillGroupRouter } from './inbound/routers/skill-group.router';
import { HuggingFaceSkillCatalogSourceAdapter } from './outbound/adapters/catalog/hugging-face-skill-catalog-source.adapter';
import { InstalledSkillCatalogSourceAdapter } from './outbound/adapters/catalog/installed-skill-catalog-source.adapter';
import { LilkaMarketplaceSkillCatalogSourceAdapter } from './outbound/adapters/catalog/lilka-marketplace-skill-catalog-source.adapter';
import { SkillRegistryCatalogSourceAdapter } from './outbound/adapters/catalog/skill-registry-catalog-source.adapter';
import { SkillsShCatalogSourceAdapter } from './outbound/adapters/catalog/skills-sh-catalog-source.adapter';
import { EventPublisherAdapter } from './outbound/adapters/event-publisher.adapter';
import { SkillAdapter } from './outbound/adapters/skill.adapter';
import { SkillsRegistry } from './outbound/adapters/skill.registry';
import { SkillBashAdapter } from './outbound/adapters/skill-bash.adapter';
import { SkillDirectoryScanner } from './outbound/adapters/skill-directory.scanner';
import { SkillFilesystemAdapter } from './outbound/adapters/skill-filesystem.adapter';
import { SkillFrontmatterParser } from './outbound/adapters/skill-frontmatter.parser';

@Module({
  imports: [TypeOrmModule.forFeature([SkillEntity, SkillFileEntity, SkillGroupEntity]), ToolsModule],
  providers: [
    SkillGroupService,
    SkillRouter,
    SkillGroupRouter,
    SkillFormatter,
    SkillRepository,
    SkillFileRepository,
    SkillGroupRepository,
    SkillCliService,
    SkillFilesystemAdapter,
    SkillFileSyncService,
    SkillCatalogService,
    RemoteSkillImportService,
    SkillScriptService,
    SkillValidatorService,
    SkillFrontmatterParser,
    SkillDirectoryScanner,
    SkillsRegistry,
    SkillBashAdapter,
    SkillAdapter,
    QuerySkillsUseCase,
    QuerySkillByIdUseCase,
    QuerySkillsByIdsUseCase,
    QuerySkillByNameUseCase,
    CreateSkillUseCase,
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
    CreateSkillFileUseCase,
    UpdateSkillFileUseCase,
    DeleteSkillFileUseCase,
    GetSkillScriptsUseCase,
    ExecuteSkillScriptUseCase,
    SkillRepository,
    InstalledSkillCatalogSourceAdapter,
    LilkaMarketplaceSkillCatalogSourceAdapter,
    SkillsShCatalogSourceAdapter,
    HuggingFaceSkillCatalogSourceAdapter,
    SkillRegistryCatalogSourceAdapter,
    {
      provide: SKILL_CATALOG_SOURCE,
      useFactory: (
        installed: InstalledSkillCatalogSourceAdapter,
        lilkaMarketplace: LilkaMarketplaceSkillCatalogSourceAdapter,
        skillsSh: SkillsShCatalogSourceAdapter,
        huggingFace: HuggingFaceSkillCatalogSourceAdapter,
        skillRegistry: SkillRegistryCatalogSourceAdapter,
      ) => [installed, lilkaMarketplace, skillsSh, huggingFace, skillRegistry],
      inject: [
        InstalledSkillCatalogSourceAdapter,
        LilkaMarketplaceSkillCatalogSourceAdapter,
        SkillsShCatalogSourceAdapter,
        HuggingFaceSkillCatalogSourceAdapter,
        SkillRegistryCatalogSourceAdapter,
      ],
    },
    {
      provide: SkillServiceContract,
      useClass: SkillAdapter,
    },
    {
      provide: SkillExecutionContract,
      useClass: SkillBashAdapter,
    },
    {
      provide: SkillFilesystemContract,
      useClass: SkillFilesystemAdapter,
    },
    {
      provide: EventPublisherContract,
      useClass: EventPublisherAdapter,
    },
  ],
  exports: [
    SkillGroupService,
    SkillServiceContract,
    SkillExecutionContract,
    QuerySkillsUseCase,
    QuerySkillByIdUseCase,
    QuerySkillsByIdsUseCase,
    QuerySkillByNameUseCase,
    CreateSkillUseCase,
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
    CreateSkillFileUseCase,
    UpdateSkillFileUseCase,
    DeleteSkillFileUseCase,
    GetSkillScriptsUseCase,
    ExecuteSkillScriptUseCase,
    SkillRepository,
  ],
})
export class SkillsModule {}
