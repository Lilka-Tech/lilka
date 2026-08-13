import { Module } from '@nestjs/common';
import { AgencyVersionsModule } from '../agency-versions/agency-versions.module';
import { AgentsModule } from '../agents/agents.module';
import { ModelsModule } from '../models/models.module';
import { StepsModule } from '../steps/steps.module';
import { TriggersModule } from '../triggers/triggers.module';
import { AgencyCoreModule } from './agencies-core.module';
import { AgencyVersionContract } from './domain/contracts/agency-version.contract';
import { CopyAgencyToProjectUseCase } from './domain/use-cases/copy-agency-to-project.use-case';
import { CreateAgencyUseCase } from './domain/use-cases/create-agency.use-case';
import { DeleteAgencyUseCase } from './domain/use-cases/delete-agency.use-case';
import { ImportMarketplacePackageUseCase } from './domain/use-cases/import-marketplace-package.use-case';
import { QueryAgenciesUseCase } from './domain/use-cases/query-agencies.use-case';
import { QueryAgenciesByIdsUseCase } from './domain/use-cases/query-agencies-by-ids.use-case';
import { QueryAgencyByIdUseCase } from './domain/use-cases/query-agency-by-id.use-case';
import { UpdateAgencyUseCase } from './domain/use-cases/update-agency.use-case';
import { AgencyRouter } from './inbound/routers/agency.router';
import { AgencyVersionAdapter } from './outbound/adapters/agency-version.adapter';
import { SystemAgenciesSeed } from './outbound/seed/system-agencies.seed';

@Module({
  imports: [AgencyCoreModule, AgencyVersionsModule, AgentsModule, ModelsModule, StepsModule, TriggersModule],
  providers: [
    AgencyRouter,
    QueryAgenciesUseCase,
    QueryAgencyByIdUseCase,
    QueryAgenciesByIdsUseCase,
    CreateAgencyUseCase,
    UpdateAgencyUseCase,
    DeleteAgencyUseCase,
    ImportMarketplacePackageUseCase,
    CopyAgencyToProjectUseCase,
    SystemAgenciesSeed,
    {
      provide: AgencyVersionContract,
      useClass: AgencyVersionAdapter,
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
  ],
})
export class AgencyModule {}
