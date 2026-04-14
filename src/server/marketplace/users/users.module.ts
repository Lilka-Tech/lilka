import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ListingsModule } from '../listings/listings.module';
import { MarketplaceUserEntity } from './domain/entities/marketplace-user.entity';
import { MarketplaceUserRepository } from './domain/repositories/marketplace-user.repository';
import { MarketplaceUserService } from './domain/services/marketplace-user.service';
import { MarketplaceUserRouter } from './inbound/routers/marketplace-user.router';

@Module({
  imports: [TypeOrmModule.forFeature([MarketplaceUserEntity]), ListingsModule],
  providers: [MarketplaceUserRepository, MarketplaceUserRouter, MarketplaceUserService],
  exports: [MarketplaceUserService],
})
export class UsersModule {}
