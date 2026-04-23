import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ListingEntity } from './domain/entities/listing.entity';
import { ListingRepository } from './domain/repositories/listing.repository';
import { BrowseListingsUseCase } from './domain/use-cases/browse-listings.use-case';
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

@Module({
  imports: [TypeOrmModule.forFeature([ListingEntity])],
  providers: [
    ListingRepository,
    ListingRouter,
    ListingFormatter,
    BrowseListingsUseCase,
    GetListingByIdUseCase,
    GetMyListingsUseCase,
    CreateListingUseCase,
    UpdateListingUseCase,
    PublishListingUseCase,
    UnlistListingUseCase,
    DeleteListingUseCase,
    DownloadPackageUseCase,
  ],
  exports: [TypeOrmModule, CreateListingUseCase, GetMyListingsUseCase, ListingRepository],
})
export class ListingsModule {}
