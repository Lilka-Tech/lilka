import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MarketplaceUserEntity } from './domain/entities/marketplace-user.entity';
import { MarketplaceUserService } from './domain/services/marketplace-user.service';
import { MarketplaceUserRouter } from './inbound/routers/marketplace-user.router';
import { ListingsModule } from '../listings/listings.module';

@Module({
  imports: [TypeOrmModule.forFeature([MarketplaceUserEntity]), ListingsModule],
  providers: [MarketplaceUserRouter, MarketplaceUserService],
  exports: [MarketplaceUserService],
})
export class UsersModule {}
