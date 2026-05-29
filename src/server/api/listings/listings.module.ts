import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PackageArtifactAccessAdapter } from '../packages/outbound/adapters/package-artifact-access.adapter';
import { MarketplaceUserEntity } from '../users/domain/entities/marketplace-user.entity';
import { MarketplaceUserRepository } from '../users/domain/repositories/marketplace-user.repository';
import { GetOrCreateMarketplaceUserUseCase } from '../users/domain/use-cases/get-or-create-marketplace-user.use-case';
import { TypeormMarketplaceUserRepository } from '../users/outbound/adapters/typeorm-marketplace-user.repository';
import { PackageArtifactAccessContract } from './domain/contracts/package-artifact-access.contract';
import { ListingEntity } from './domain/entities/listing.entity';
import { ListingRepository } from './domain/repositories/listing.repository';
import { BrowseListingsUseCase } from './domain/use-cases/browse-listings.use-case';
import { CountPublishedListingsBySellerUseCase } from './domain/use-cases/count-published-listings-by-seller.use-case';
import { CreateListingUseCase } from './domain/use-cases/create-listing.use-case';
import { DeleteListingUseCase } from './domain/use-cases/delete-listing.use-case';
import { DownloadPackageUseCase } from './domain/use-cases/download-package.use-case';
import { GetListingByIdUseCase } from './domain/use-cases/get-listing-by-id.use-case';
import { GetMyListingsUseCase } from './domain/use-cases/get-my-listings.use-case';
import { PublishListingUseCase } from './domain/use-cases/publish-listing.use-case';
import { UnlistListingUseCase } from './domain/use-cases/unlist-listing.use-case';
import { UpdateListingUseCase } from './domain/use-cases/update-listing.use-case';
import { ListingFormatter } from './inbound/formatters/listing.formatter';
import { ListingRouter } from './inbound/routers/listing.router';
import { TypeormListingRepository } from './outbound/adapters/typeorm-listing.repository';

@Module({
  imports: [TypeOrmModule.forFeature([ListingEntity, MarketplaceUserEntity])],
  providers: [
    TypeormListingRepository,
    {
      provide: ListingRepository,
      useClass: TypeormListingRepository,
    },
    ListingRouter,
    ListingFormatter,
    TypeormMarketplaceUserRepository,
    {
      provide: MarketplaceUserRepository,
      useClass: TypeormMarketplaceUserRepository,
    },
    GetOrCreateMarketplaceUserUseCase,
    BrowseListingsUseCase,
    CountPublishedListingsBySellerUseCase,
    GetListingByIdUseCase,
    GetMyListingsUseCase,
    PackageArtifactAccessAdapter,
    {
      provide: PackageArtifactAccessContract,
      useClass: PackageArtifactAccessAdapter,
    },
    CreateListingUseCase,
    UpdateListingUseCase,
    PublishListingUseCase,
    UnlistListingUseCase,
    DeleteListingUseCase,
    DownloadPackageUseCase,
  ],
  exports: [TypeOrmModule, CreateListingUseCase, GetMyListingsUseCase, CountPublishedListingsBySellerUseCase],
})
export class ListingsModule {}
