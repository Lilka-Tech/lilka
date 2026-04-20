import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyModule } from '@/server/lilka/agencies/agencies.module';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { AgencyRestorerContract } from './domain/contracts/agency-restorer.contract';
import { AgencySnapshotterContract } from './domain/contracts/agency-snapshotter.contract';
import { AgencyVersionEntity } from './domain/entities/agency-version.entity';
import { AgencyVersionRepository } from './domain/repositories/agency-version.repository';
import { SnapshotDiffService } from './domain/services/snapshot-diff.service';
import { VersionLabelService } from './domain/services/version-label.service';
import { CreateVersionUseCase } from './domain/use-cases/create-version.use-case';
import { DiffVersionsUseCase } from './domain/use-cases/diff-versions.use-case';
import { QueryVersionByIdUseCase } from './domain/use-cases/query-version-by-id.use-case';
import { QueryVersionsByAgencyUseCase } from './domain/use-cases/query-versions-by-agency.use-case';
import { RevertToVersionUseCase } from './domain/use-cases/revert-to-version.use-case';
import { AgencyVersionFormatter } from './inbound/formatters/agency-version.formatter';
import { AgencyVersionRouter } from './inbound/routers/agency-version.router';
import { AgencyRestorerAdapter } from './outbound/adapters/agency-restorer.adapter';
import { AgencySnapshotterAdapter } from './outbound/adapters/agency-snapshotter.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([AgencyVersionEntity]), AgencyModule, StepsModule],
  providers: [
    AgencyVersionRouter,
    AgencyVersionRepository,
    AgencyVersionFormatter,
    SnapshotDiffService,
    VersionLabelService,
    QueryVersionsByAgencyUseCase,
    QueryVersionByIdUseCase,
    CreateVersionUseCase,
    RevertToVersionUseCase,
    DiffVersionsUseCase,
    AgencySnapshotterAdapter,
    AgencyRestorerAdapter,
    DomainErrorMapper,
    {
      provide: AgencySnapshotterContract,
      useClass: AgencySnapshotterAdapter,
    },
    {
      provide: AgencyRestorerContract,
      useClass: AgencyRestorerAdapter,
    },
  ],
  exports: [QueryVersionsByAgencyUseCase, QueryVersionByIdUseCase, CreateVersionUseCase, RevertToVersionUseCase, DiffVersionsUseCase],
})
export class AgencyVersionsModule {}
