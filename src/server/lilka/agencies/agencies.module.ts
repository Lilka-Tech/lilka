import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { AgencyOutputWriterContract } from './domain/contracts/agency-output-writer.contract';
import { AgencyServiceContract } from './domain/contracts/agency-service.contract';
import { StepContract } from './domain/contracts/step.contract';
import { StepLookupContract } from './domain/contracts/step-lookup.contract';
import { AgencyEntity } from './domain/entities/agency.entity';
import { AgencyRepository } from './domain/repositories/agency.repository';
import { CreateAgencyUseCase } from './domain/use-cases/create-agency.use-case';
import { DeleteAgencyUseCase } from './domain/use-cases/delete-agency.use-case';
import { QueryAgenciesUseCase } from './domain/use-cases/query-agencies.use-case';
import { QueryAgencyByIdUseCase } from './domain/use-cases/query-agency-by-id.use-case';
import { UpdateAgencyUseCase } from './domain/use-cases/update-agency.use-case';
import { WriteAgencyOutputUseCase } from './domain/use-cases/write-agency-output.use-case';
import { AgencyFormatter } from './inbound/formatters/agency.formatter';
import { AgencyRouter } from './inbound/routers/agency.router';
import { AgencyAdapter } from './outbound/adapters/agency.adapter';
import { AgencyOutputWriterAdapter } from './outbound/adapters/agency-output-writer.adapter';
import { StepAdapter } from './outbound/adapters/step.adapter';
import { StepLookupAdapter } from './outbound/adapters/step-lookup.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([AgencyEntity, StepEntity]), StepsModule],
  providers: [
    AgencyRouter,
    AgencyRepository,
    AgencyOutputWriterAdapter,
    StepLookupAdapter,
    QueryAgenciesUseCase,
    QueryAgencyByIdUseCase,
    CreateAgencyUseCase,
    UpdateAgencyUseCase,
    DeleteAgencyUseCase,
    WriteAgencyOutputUseCase,
    AgencyFormatter,
    DomainErrorMapper,
    AgencyAdapter,
    {
      provide: AgencyOutputWriterContract,
      useClass: AgencyOutputWriterAdapter,
    },
    {
      provide: AgencyServiceContract,
      useClass: AgencyAdapter,
    },
    {
      provide: StepContract,
      useClass: StepAdapter,
    },
    {
      provide: StepLookupContract,
      useClass: StepLookupAdapter,
    },
  ],
  exports: [
    AgencyServiceContract,
    QueryAgenciesUseCase,
    QueryAgencyByIdUseCase,
    CreateAgencyUseCase,
    UpdateAgencyUseCase,
    DeleteAgencyUseCase,
    WriteAgencyOutputUseCase,
  ],
})
export class AgencyModule {}
