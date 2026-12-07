import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenancyModule } from '@/server/api/tenancy/tenancy.module';
import { UserAccountsModule } from '@/server/api/users/user-accounts.module';
import { CatalogPublishingModule } from '../catalog-publishing/catalog-publishing.module';
import { MarketplaceModule } from '../marketplace/marketplace.module';
import { AgencyMarketplaceAccessContract } from './domain/contracts/agency-marketplace-access.contract';
import { AgencyCatalogEntryEntity } from './domain/entities/agency-catalog-entry.entity';
import { AgencyCatalogRepository } from './domain/repositories/agency-catalog.repository';
import { BrowseAgencyCatalogUseCase } from './domain/use-cases/browse-agency-catalog.use-case';
import { CountPublishedAgenciesByPublisherUseCase } from './domain/use-cases/count-published-agencies-by-publisher.use-case';
import { DownloadAgencyUseCase } from './domain/use-cases/download-agency.use-case';
import { PublishAgencyUseCase } from './domain/use-cases/publish-agency.use-case';
import { AgencyCatalogRouter } from './inbound/routers/agency-catalog.router';
import { AgencyMarketplaceAccessAdapter } from './outbound/adapters/agency-marketplace-access.adapter';
import { TypeOrmAgencyCatalogRepository } from './outbound/adapters/typeorm-agency-catalog.repository';

@Module({
  imports: [CatalogPublishingModule, TypeOrmModule.forFeature([AgencyCatalogEntryEntity]), UserAccountsModule, MarketplaceModule, TenancyModule],
  providers: [
    AgencyCatalogRouter,
    { provide: AgencyCatalogRepository, useClass: TypeOrmAgencyCatalogRepository },
    { provide: AgencyMarketplaceAccessContract, useClass: AgencyMarketplaceAccessAdapter },
    BrowseAgencyCatalogUseCase,
    CountPublishedAgenciesByPublisherUseCase,
    PublishAgencyUseCase,
    DownloadAgencyUseCase,
  ],
  exports: [CountPublishedAgenciesByPublisherUseCase],
})
export class AgencyCatalogModule {}
