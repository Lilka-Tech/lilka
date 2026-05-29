import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyCatalogEntryEntity } from '../agency-catalog/domain/entities/agency-catalog-entry.entity';
import { SkillCatalogEntryEntity } from '../skill-catalog/domain/entities/skill-catalog-entry.entity';
import { ListingLookupContract } from './domain/contracts/listing-lookup.contract';
import { UserEntity } from './domain/entities/user.entity';
import { UserRepository } from './domain/repositories/user.repository';
import { GetOrCreateUserUseCase } from './domain/use-cases/get-or-create-user.use-case';
import { GetSellerProfileUseCase } from './domain/use-cases/get-seller-profile.use-case';
import { GetUserPreferencesUseCase } from './domain/use-cases/get-user-preferences.use-case';
import { UpdateUserPreferencesUseCase } from './domain/use-cases/update-user-preferences.use-case';
import { UpdateUserProfileUseCase } from './domain/use-cases/update-user-profile.use-case';
import { MarketplaceTrpcContext } from './inbound/middlewares/marketplace-trpc.context';
import { UserRouter } from './inbound/routers/user.router';
import { ListingLookupAdapter } from './outbound/adapters/listing-lookup.adapter';
import { TypeOrmUserRepository } from './outbound/adapters/typeorm-user.repository';

@Module({
  imports: [TypeOrmModule.forFeature([UserEntity, AgencyCatalogEntryEntity, SkillCatalogEntryEntity])],
  providers: [
    UserRouter,
    MarketplaceTrpcContext,
    GetOrCreateUserUseCase,
    UpdateUserProfileUseCase,
    GetSellerProfileUseCase,
    GetUserPreferencesUseCase,
    UpdateUserPreferencesUseCase,
    { provide: UserRepository, useClass: TypeOrmUserRepository },
    { provide: ListingLookupContract, useClass: ListingLookupAdapter },
  ],
  exports: [GetOrCreateUserUseCase, UserRepository],
})
export class UsersModule {}
