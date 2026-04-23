import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ListingEntity } from '../listings/domain/entities/listing.entity';
import { ListingsModule } from '../listings/listings.module';
import { ListingLookupContract } from './domain/contracts/listing-lookup.contract';
import { MarketplaceUserEntity } from './domain/entities/marketplace-user.entity';
import { MarketplaceUserRepository } from './domain/repositories/marketplace-user.repository';
import { MarketplaceUserService } from './domain/services/marketplace-user.service';
import { GetOrCreateMarketplaceUserUseCase } from './domain/use-cases/get-or-create-marketplace-user.use-case';
import { GetSellerProfileUseCase } from './domain/use-cases/get-seller-profile.use-case';
import { UpdateMarketplaceUserProfileUseCase } from './domain/use-cases/update-marketplace-user-profile.use-case';
import { MarketplaceUserFormatter } from './inbound/formatters/marketplace-user.formatter';
import { MarketplaceUserRouter } from './inbound/routers/marketplace-user.router';
import { ListingLookupAdapter } from './outbound/adapters/listing-lookup.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([MarketplaceUserEntity, ListingEntity]), ListingsModule],
  providers: [
    MarketplaceUserRepository,
    MarketplaceUserRouter,
    GetOrCreateMarketplaceUserUseCase,
    UpdateMarketplaceUserProfileUseCase,
    GetSellerProfileUseCase,
    MarketplaceUserService,
    MarketplaceUserFormatter,
    ListingLookupAdapter,
    {
      provide: ListingLookupContract,
      useClass: ListingLookupAdapter,
    },
  ],
  exports: [MarketplaceUserService],
})
export class UsersModule {}
