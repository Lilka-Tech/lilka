import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import {
  BrowseListingsInputSchema,
  BrowseListingsOutputSchema,
  CreateListingInputSchema,
  ListingOutputSchema,
  UpdateListingInputSchema,
} from '../dtos/listing.dtos';
import type { BrowseListingsInput, CreateListingInput, UpdateListingInput } from '../dtos/listing.dtos';
import { ListingService } from '../../domain/services/listing.service';

@Router()
export class ListingRouter {
  constructor(private readonly listingService: ListingService) {}

  @Query({ input: BrowseListingsInputSchema, output: BrowseListingsOutputSchema })
  async browseListings(@Input() input: BrowseListingsInput) {
    const result = await this.listingService.browseListings(input);
    return {
      listings: result.listings.map((l: any) => this.toListingOutput(l)),
      total: result.total,
      page: result.page,
    };
  }

  @Query({ input: z.string(), output: ListingOutputSchema })
  async getListingById(@Input() id: string) {
    const listing = await this.listingService.getListingById(id);
    return this.toListingOutput(listing);
  }

  @Query({ output: z.array(ListingOutputSchema) })
  async getMyListings(@Input('sellerId') sellerId: string) {
    const listings = await this.listingService.getMyListings(sellerId);
    return listings.map((l: any) => this.toListingOutput(l));
  }

  @Mutation({ input: CreateListingInputSchema, output: ListingOutputSchema })
  async createListing(@Input('sellerId') sellerId: string, @Input() data: CreateListingInput) {
    const listing = await this.listingService.createListing(sellerId, data);
    return this.toListingOutput(listing);
  }

  @Mutation({ input: UpdateListingInputSchema, output: ListingOutputSchema })
  async updateListing(@Input('sellerId') sellerId: string, @Input() data: UpdateListingInput) {
    const listing = await this.listingService.updateListing(sellerId, data);
    return this.toListingOutput(listing);
  }

  @Mutation({ input: z.string(), output: ListingOutputSchema })
  async publishListing(@Input('sellerId') sellerId: string, @Input() listingId: string) {
    const listing = await this.listingService.publishListing(sellerId, listingId);
    return this.toListingOutput(listing);
  }

  @Mutation({ input: z.string(), output: ListingOutputSchema })
  async unlistListing(@Input('sellerId') sellerId: string, @Input() listingId: string) {
    const listing = await this.listingService.unlistListing(sellerId, listingId);
    return this.toListingOutput(listing);
  }

  @Mutation({ input: z.string(), output: z.void() })
  async deleteListing(@Input('sellerId') sellerId: string, @Input() listingId: string) {
    await this.listingService.deleteListing(sellerId, listingId);
  }

  @Query({ input: z.string(), output: z.record(z.string(), z.any()) })
  async downloadPackage(@Input() listingId: string) {
    return this.listingService.downloadPackage(listingId);
  }

  private toListingOutput(listing: any) {
    return {
      id: listing.id,
      sellerId: listing.sellerId,
      sellerName: listing.seller?.displayName ?? '',
      sellerAvatarUrl: listing.seller?.avatarUrl ?? null,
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
}
