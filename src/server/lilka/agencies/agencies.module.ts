import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyVersionsModule } from '../agency-versions/agency-versions.module';
import { AgencyVersionContract } from './domain/contracts/agency-version.contract';
import { AgencyEntity } from './domain/entities/agency.entity';
import { AgencyRepository } from './domain/repositories/agency.repository';
import { CreateAgencyUseCase } from './domain/use-cases/create-agency.use-case';
import { DeleteAgencyUseCase } from './domain/use-cases/delete-agency.use-case';
import { QueryAgenciesUseCase } from './domain/use-cases/query-agencies.use-case';
import { QueryAgencyByIdUseCase } from './domain/use-cases/query-agency-by-id.use-case';
import { UpdateAgencyUseCase } from './domain/use-cases/update-agency.use-case';
import { AgencyRouter } from './inbound/routers/agency.router';
import { AgencyVersionAdapter } from './outbound/adapters/agency-version.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([AgencyEntity]), AgencyVersionsModule],
  providers: [
    AgencyRouter,
    AgencyRepository,
    QueryAgenciesUseCase,
    QueryAgencyByIdUseCase,
    CreateAgencyUseCase,
    UpdateAgencyUseCase,
    DeleteAgencyUseCase,
    {
      provide: AgencyVersionContract,
      useClass: AgencyVersionAdapter,
    },
  ],
  exports: [AgencyRepository, QueryAgenciesUseCase, QueryAgencyByIdUseCase, CreateAgencyUseCase, UpdateAgencyUseCase, DeleteAgencyUseCase],
})
export class AgencyModule {}
