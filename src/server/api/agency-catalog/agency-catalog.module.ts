import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CatalogPublishingModule } from '../catalog-publishing/catalog-publishing.module';
import { UserAccountsModule } from '../users/user-accounts.module';
import { MarketplaceModule } from '../marketplace/marketplace.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import { AgencyCatalogEntryEntity } from './domain/entities/agency-catalog-entry.entity';
import { AgencyCatalogRepository } from './domain/repositories/agency-catalog.repository';
import { BrowseAgencyCatalogUseCase } from './domain/use-cases/browse-agency-catalog.use-case';
import { CountPublishedAgenciesByPublisherUseCase } from './domain/use-cases/count-published-agencies-by-publisher.use-case';
import { DownloadAgencyUseCase } from './domain/use-cases/download-agency.use-case';
import { PublishAgencyUseCase } from './domain/use-cases/publish-agency.use-case';
import { AgencyCatalogRouter } from './inbound/routers/agency-catalog.router';
import { TypeOrmAgencyCatalogRepository } from './outbound/adapters/typeorm-agency-catalog.repository';
import { AgencyCatalogSeed } from './outbound/seed/agency-catalog.seed';

@Module({
  imports: [CatalogPublishingModule, TypeOrmModule.forFeature([AgencyCatalogEntryEntity]), UserAccountsModule, MarketplaceModule, TenancyModule],
  providers: [
    AgencyCatalogRouter,
    AgencyCatalogSeed,
    { provide: AgencyCatalogRepository, useClass: TypeOrmAgencyCatalogRepository },
    BrowseAgencyCatalogUseCase,
    CountPublishedAgenciesByPublisherUseCase,
    PublishAgencyUseCase,
    DownloadAgencyUseCase,
  ],
  exports: [CountPublishedAgenciesByPublisherUseCase],
})
export class AgencyCatalogModule {}
