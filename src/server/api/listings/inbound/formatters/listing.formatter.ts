import { strict as assert } from 'node:assert';
import { Injectable } from '@nestjs/common';
import type { ListingOutput } from '../../domain/dtos/listing.dto';
import type { ListingEntity } from '../../domain/entities/listing.entity';

@Injectable()
export class ListingFormatter {
  toListingResponse(listing: ListingEntity): ListingOutput {
    assert(listing.seller, `Listing ${listing.id} loaded without seller relation — include relations seller in the query`);
    return {
      id: listing.id,
      publisherId: listing.sellerId,
      publisherName: listing.seller.displayName,
      publisherAvatarUrl: listing.seller.avatarUrl,
      sellerId: listing.sellerId,
      sellerName: listing.seller.displayName,
      sellerAvatarUrl: listing.seller.avatarUrl,
      type: listing.type,
      title: listing.title,
      description: listing.description,
      tags: listing.tags,
      price: listing.price,
      currency: listing.currency,
      status: listing.status,
      downloadCount: listing.downloadCount,
      createdAt: listing.createdAt instanceof Date ? listing.createdAt.toISOString() : listing.createdAt,
      publishedAt: listing.publishedAt instanceof Date ? listing.publishedAt.toISOString() : listing.publishedAt,
    };
  }

  toListingListResponse(listings: ListingEntity[]): ListingOutput[] {
    return listings.map((listing) => this.toListingResponse(listing));
  }
}
