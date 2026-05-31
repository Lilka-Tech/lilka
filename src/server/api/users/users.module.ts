import { Module } from '@nestjs/common';
import { AgencyCatalogModule } from '../agency-catalog/agency-catalog.module';
import { SkillCatalogModule } from '../skill-catalog/skill-catalog.module';
import { ListingLookupContract } from './domain/contracts/listing-lookup.contract';
import { GetSellerProfileUseCase } from './domain/use-cases/get-seller-profile.use-case';
import { GetUserPreferencesUseCase } from './domain/use-cases/get-user-preferences.use-case';
import { UpdateUserPreferencesUseCase } from './domain/use-cases/update-user-preferences.use-case';
import { UpdateUserProfileUseCase } from './domain/use-cases/update-user-profile.use-case';
import { MarketplaceTrpcContext } from './inbound/middlewares/marketplace-trpc.context';
import { UserRouter } from './inbound/routers/user.router';
import { ListingLookupAdapter } from './outbound/adapters/listing-lookup.adapter';
import { UserAccountsModule } from './user-accounts.module';

@Module({
  imports: [UserAccountsModule, AgencyCatalogModule, SkillCatalogModule],
  providers: [
    UserRouter,
    MarketplaceTrpcContext,
    UpdateUserProfileUseCase,
    GetSellerProfileUseCase,
    GetUserPreferencesUseCase,
    UpdateUserPreferencesUseCase,
    { provide: ListingLookupContract, useClass: ListingLookupAdapter },
  ],
})
export class UsersModule {}
