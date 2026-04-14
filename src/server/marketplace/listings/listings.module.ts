import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ListingEntity } from './domain/entities/listing.entity';
import { ListingsRepository } from './domain/repositories/listings.repository';
import { ListingService } from './domain/services/listing.service';
import { ListingFormatter } from './inbound/formatters/listing.formatter';
import { ListingRouter } from './inbound/routers/listing.router';

@Module({
  imports: [TypeOrmModule.forFeature([ListingEntity])],
  providers: [ListingsRepository, ListingRouter, ListingService, ListingFormatter],
  exports: [ListingService, TypeOrmModule],
})
export class ListingsModule {}
