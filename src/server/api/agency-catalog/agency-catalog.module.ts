import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersModule } from '../users/users.module';
import { AgencyCatalogEntryEntity } from './domain/entities/agency-catalog-entry.entity';
import { AgencyCatalogRepository } from './domain/repositories/agency-catalog.repository';
import { BrowseAgencyCatalogUseCase } from './domain/use-cases/browse-agency-catalog.use-case';
import { DownloadAgencyUseCase } from './domain/use-cases/download-agency.use-case';
import { PublishAgencyUseCase } from './domain/use-cases/publish-agency.use-case';
import { AgencyCatalogRouter } from './inbound/routers/agency-catalog.router';
import { TypeOrmAgencyCatalogRepository } from './outbound/adapters/typeorm-agency-catalog.repository';

@Module({
  imports: [TypeOrmModule.forFeature([AgencyCatalogEntryEntity]), UsersModule],
  providers: [
    AgencyCatalogRouter,
    { provide: AgencyCatalogRepository, useClass: TypeOrmAgencyCatalogRepository },
    BrowseAgencyCatalogUseCase,
    PublishAgencyUseCase,
    DownloadAgencyUseCase,
  ],
  exports: [BrowseAgencyCatalogUseCase, PublishAgencyUseCase, DownloadAgencyUseCase],
})
export class AgencyCatalogModule {}
