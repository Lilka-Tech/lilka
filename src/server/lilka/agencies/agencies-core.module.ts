import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyEntity } from './domain/entities/agency.entity';
import { AgencyRepository } from './domain/repositories/agency.repository';
import { QueryAgenciesUseCase } from './domain/use-cases/query-agencies.use-case';
import { QueryAgencyByIdUseCase } from './domain/use-cases/query-agency-by-id.use-case';

@Module({
  imports: [TypeOrmModule.forFeature([AgencyEntity])],
  providers: [AgencyRepository, QueryAgencyByIdUseCase, QueryAgenciesUseCase],
  exports: [AgencyRepository, QueryAgencyByIdUseCase, QueryAgenciesUseCase, TypeOrmModule],
})
export class AgencyCoreModule {}
