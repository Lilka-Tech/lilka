import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { ForbiddenException } from '@nestjs/common';
import {
  BrowseListingsInputSchema,
  BrowseListingsOutputSchema,
  CreateListingInputSchema,
  ListingOutputSchema,
  UpdateListingInputSchema,
} from '../dtos/listing.dtos';
import type { BrowseListingsInput, CreateListingInput, UpdateListingInput } from '../dtos/listing.dtos';
import { ListingService } from '../../domain/services/listing.service';
import type { MarketplaceContextData } from '../../../auth/marketplace-trpc.context';

@Router()
export class ListingRouter {
  constructor(private readonly listingService: ListingService) {}

  private requireSellerId(ctx: MarketplaceContextData): string {
    if (!ctx.sellerId) throw new ForbiddenException('Authentication required');
    return ctx.sellerId;
  }

  @Query({ input: BrowseListingsInputSchema, output: BrowseListingsOutputSchema })
  async browseListings(@Input() input: BrowseListingsInput) {
    const result = await this.listingService.browseListings(input);
    return {
      listings: result.listings.map((l: any) => toListingOutput(l)),
      total: result.total,
      page: result.page,
    };
  }

  @Query({ input: z.string(), output: ListingOutputSchema })
  async getListingById(@Input() id: string) {
    const listing = await this.listingService.getListingById(id);
    return toListingOutput(listing);
  }

  @Query({ output: z.array(ListingOutputSchema) })
  async getMyListings(@Ctx() ctx: MarketplaceContextData) {
    const sellerId = this.requireSellerId(ctx);
    const listings = await this.listingService.getMyListings(sellerId);
    return listings.map((l: any) => toListingOutput(l));
  }

  @Mutation({ input: CreateListingInputSchema, output: ListingOutputSchema })
  async createListing(@Ctx() ctx: MarketplaceContextData, @Input() data: CreateListingInput) {
    const sellerId = this.requireSellerId(ctx);
    const listing = await this.listingService.createListing(sellerId, data);
    return toListingOutput(listing);
  }

  @Mutation({ input: UpdateListingInputSchema, output: ListingOutputSchema })
  async updateListing(@Ctx() ctx: MarketplaceContextData, @Input() data: UpdateListingInput) {
    const sellerId = this.requireSellerId(ctx);
    const listing = await this.listingService.updateListing(sellerId, data);
    return toListingOutput(listing);
  }

  @Mutation({ input: z.string(), output: ListingOutputSchema })
  async publishListing(@Ctx() ctx: MarketplaceContextData, @Input() listingId: string) {
    const sellerId = this.requireSellerId(ctx);
    const listing = await this.listingService.publishListing(sellerId, listingId);
    return toListingOutput(listing);
  }

  @Mutation({ input: z.string(), output: ListingOutputSchema })
  async unlistListing(@Ctx() ctx: MarketplaceContextData, @Input() listingId: string) {
    const sellerId = this.requireSellerId(ctx);
    const listing = await this.listingService.unlistListing(sellerId, listingId);
    return toListingOutput(listing);
  }

  @Mutation({ input: z.string(), output: z.void() })
  async deleteListing(@Ctx() ctx: MarketplaceContextData, @Input() listingId: string) {
    const sellerId = this.requireSellerId(ctx);
    await this.listingService.deleteListing(sellerId, listingId);
  }

  @Query({ input: z.string(), output: z.record(z.string(), z.any()) })
  async downloadPackage(@Input() listingId: string) {
    return this.listingService.downloadPackage(listingId);
  }
}

function toListingOutput(listing: any) {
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
