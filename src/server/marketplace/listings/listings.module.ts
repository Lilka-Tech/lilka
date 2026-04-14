import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ListingEntity } from './domain/entities/listing.entity';
import { ListingsRepository } from './domain/repositories/listings.repository';
import { ListingService } from './domain/services/listing.service';
import { ListingRouter } from './inbound/routers/listing.router';
import { ListingMapper } from './outbound/mappers/listing.mapper';

@Module({
  imports: [TypeOrmModule.forFeature([ListingEntity])],
  providers: [ListingsRepository, ListingRouter, ListingService, ListingMapper],
  exports: [ListingService, TypeOrmModule],
})
export class ListingsModule {}
