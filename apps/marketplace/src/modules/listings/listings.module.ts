import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ListingEntity } from './domain/entities/listing.entity';
import { ListingService } from './domain/services/listing.service';
import { ListingRouter } from './inbound/routers/listing.router';

@Module({
  imports: [TypeOrmModule.forFeature([ListingEntity])],
  providers: [ListingRouter, ListingService],
  exports: [ListingService, TypeOrmModule],
})
export class ListingsModule {}
