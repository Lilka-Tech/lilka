import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProjectsModule } from '../projects/projects.module';
import { AgencyEntity } from './domain/entities/agency.entity';
import { AgencyRepository } from './domain/repositories/agency.repository';
import { QueryAgenciesUseCase } from './domain/use-cases/query-agencies.use-case';
import { QueryAgencyByIdUseCase } from './domain/use-cases/query-agency-by-id.use-case';
import { AgencyRepositoryAdapter } from './outbound/adapters/agency.repository.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([AgencyEntity]), forwardRef(() => ProjectsModule)],
  providers: [
    {
      provide: AgencyRepository,
      useClass: AgencyRepositoryAdapter,
    },
    QueryAgencyByIdUseCase,
    QueryAgenciesUseCase,
  ],
  exports: [AgencyRepository, QueryAgencyByIdUseCase, QueryAgenciesUseCase, TypeOrmModule],
})
export class AgencyCoreModule {}
