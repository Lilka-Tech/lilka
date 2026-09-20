import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyVersionsModule } from '../agency-versions/agency-versions.module';
import { AgentsModule } from '../agents/agents.module';
import { HarnessModule } from '../harness/harness.module';
import { MarketplaceInstallationEntity } from '../marketplace-catalog/domain/marketplace-installation.entity';
import { ModelsModule } from '../models/models.module';
import { ProjectSystemSeedContract } from '../projects/domain/contracts/project-system-seed.contract';
import { ProjectsModule } from '../projects/projects.module';
import { StepEntity } from '../steps/domain/entities/step.entity';
import { StepsModule } from '../steps/steps.module';
import { TaskEntity } from '../tasks/domain/entities/task.entity';
import { ToolEntity } from '../tools/domain/entities/tool.entity';
import { TriggerEntity } from '../triggers/domain/entities/trigger.entity';
import { TriggersModule } from '../triggers/triggers.module';
import { AgencyCoreModule } from './agencies-core.module';
import { AgencyVersionContract } from './domain/contracts/agency-version.contract';
import { CloudAgencyArtifactSourceBuilder } from './domain/services/cloud-agency-artifact-source.builder';
import { CopyAgencyToProjectUseCase } from './domain/use-cases/copy-agency-to-project.use-case';
import { CreateAgencyUseCase } from './domain/use-cases/create-agency.use-case';
import { DeleteAgencyUseCase } from './domain/use-cases/delete-agency.use-case';
import { ImportMarketplacePackageUseCase } from './domain/use-cases/import-marketplace-package.use-case';
import { PublishAgencyCloudArtifactUseCase } from './domain/use-cases/publish-agency-cloud-artifact.use-case';
import { QueryAgenciesUseCase } from './domain/use-cases/query-agencies.use-case';
import { QueryAgenciesByIdsUseCase } from './domain/use-cases/query-agencies-by-ids.use-case';
import { QueryAgencyByIdUseCase } from './domain/use-cases/query-agency-by-id.use-case';
import { UpdateAgencyUseCase } from './domain/use-cases/update-agency.use-case';
import { AgencyRouter } from './inbound/routers/agency.router';
import { AgencyVersionAdapter } from './outbound/adapters/agency-version.adapter';
import { ProjectSystemSeedAdapter } from './outbound/adapters/project-system-seed.adapter';
import { AgencyCloudEnabledMigrationSeed } from './outbound/seed/agency-cloud-enabled-migration.seed';
import { SystemAgenciesSeed } from './outbound/seed/system-agencies.seed';
import { VideoEditingAgencySeed } from './outbound/seed/video-editing-agency.seed';

@Module({
  imports: [
    TypeOrmModule.forFeature([StepEntity, TaskEntity, TriggerEntity, ToolEntity, MarketplaceInstallationEntity]),
    forwardRef(() => AgencyCoreModule),
    AgencyVersionsModule,
    forwardRef(() => AgentsModule),
    ModelsModule,
    forwardRef(() => StepsModule),
    TriggersModule,
    forwardRef(() => ProjectsModule),
    HarnessModule,
  ],
  providers: [
    AgencyRouter,
    CloudAgencyArtifactSourceBuilder,
    QueryAgenciesUseCase,
    QueryAgencyByIdUseCase,
    QueryAgenciesByIdsUseCase,
    CreateAgencyUseCase,
    UpdateAgencyUseCase,
    DeleteAgencyUseCase,
    ImportMarketplacePackageUseCase,
    CopyAgencyToProjectUseCase,
    PublishAgencyCloudArtifactUseCase,
    SystemAgenciesSeed,
    VideoEditingAgencySeed,
    AgencyCloudEnabledMigrationSeed,
    {
      provide: AgencyVersionContract,
      useClass: AgencyVersionAdapter,
    },
    {
      provide: ProjectSystemSeedContract,
      useClass: ProjectSystemSeedAdapter,
    },
  ],
  exports: [
    AgencyCoreModule,
    QueryAgenciesUseCase,
    QueryAgencyByIdUseCase,
    QueryAgenciesByIdsUseCase,
    CreateAgencyUseCase,
    UpdateAgencyUseCase,
    DeleteAgencyUseCase,
    CopyAgencyToProjectUseCase,
    SystemAgenciesSeed,
    ProjectSystemSeedContract,
  ],
})
export class AgencyModule {}
