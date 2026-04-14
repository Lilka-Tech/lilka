import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ListingsModule } from '../listings/listings.module';
import { MarketplaceUserEntity } from './domain/entities/marketplace-user.entity';
import { MarketplaceUserRepository } from './domain/repositories/marketplace-user.repository';
import { MarketplaceUserService } from './domain/services/marketplace-user.service';
import { MarketplaceUserFormatter } from './inbound/formatters/marketplace-user.formatter';
import { MarketplaceUserRouter } from './inbound/routers/marketplace-user.router';

@Module({
  imports: [TypeOrmModule.forFeature([MarketplaceUserEntity]), ListingsModule],
  providers: [
    MarketplaceUserRepository,
    MarketplaceUserRouter,
    MarketplaceUserService,
    MarketplaceUserFormatter,
  ],
  exports: [MarketplaceUserService],
})
export class UsersModule {}
