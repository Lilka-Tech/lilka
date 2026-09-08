import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyVersionRepository } from '@/server/lilka/agency-versions/application/repositories/agency-version.repository';
import { AgencyVersionEntity } from './domain/entities/agency-version.entity';
import { CreateVersionUseCase } from './domain/use-cases/create-version.use-case';
import { GetCurrentVersionUseCase } from './domain/use-cases/get-current-version.use-case';
import { QueryVersionByIdUseCase } from './domain/use-cases/query-version-by-id.use-case';
import { QueryVersionsByAgencyUseCase } from './domain/use-cases/query-versions-by-agency.use-case';
import { SaveAsNewVersionUseCase } from './domain/use-cases/save-as-new-version.use-case';
import { SetCurrentVersionUseCase } from './domain/use-cases/set-current-version.use-case';
import { UpdateVersionUseCase } from './domain/use-cases/update-version.use-case';
import { AgencyVersionRouter } from './inbound/routers/agency-version.router';

@Module({
  imports: [TypeOrmModule.forFeature([AgencyVersionEntity])],
  providers: [
    AgencyVersionRouter,
    AgencyVersionRepository,
    QueryVersionsByAgencyUseCase,
    QueryVersionByIdUseCase,
    CreateVersionUseCase,
    GetCurrentVersionUseCase,
    SetCurrentVersionUseCase,
    UpdateVersionUseCase,
    SaveAsNewVersionUseCase,
  ],
  exports: [AgencyVersionRepository, UpdateVersionUseCase, GetCurrentVersionUseCase, CreateVersionUseCase, QueryVersionsByAgencyUseCase],
})
export class AgencyVersionsModule {}
