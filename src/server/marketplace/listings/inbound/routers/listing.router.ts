import { ForbiddenException, Inject } from '@nestjs/common';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import type {
  BrowseListingsInput,
  CreateListingInput,
  UpdateListingInput,
} from '../../domain/dtos/listing.dto';
import {
  BrowseListingsInputSchema,
  BrowseListingsOutputSchema,
  CreateListingInputSchema,
  ListingOutputSchema,
  UpdateListingInputSchema,
} from '../../domain/dtos/listing.dto';
import { ListingService } from '../../domain/services/listing.service';
import type { MarketplaceContext } from '../../domain/types/marketplace-context.type';
import { ListingMapper } from '../../outbound/mappers/listing.mapper';

@Router({ alias: 'listingRouter' })
export class ListingRouter {
  constructor(
    @Inject(ListingService) private readonly listingService: ListingService,
    private readonly listingMapper: ListingMapper,
  ) {}

  private requireSellerId(ctx: MarketplaceContext): string {
    if (!ctx.sellerId) throw new ForbiddenException('Authentication required');
    return ctx.sellerId;
  }

  @Query({ input: BrowseListingsInputSchema, output: BrowseListingsOutputSchema })
  async browseListings(@Input() input: BrowseListingsInput) {
    const result = await this.listingService.browseListings(input);
    return {
      listings: result.listings.map((listing) => this.listingMapper.toOutput(listing)),
      total: result.total,
      page: result.page,
    };
  }

  @Query({ input: z.string(), output: ListingOutputSchema })
  async getListingById(@Input() id: string) {
    const listing = await this.listingService.getListingById(id);
    return this.listingMapper.toOutput(listing);
  }

  @Query({ output: z.array(ListingOutputSchema) })
  async getMyListings(@Ctx() ctx: MarketplaceContext) {
    const sellerId = this.requireSellerId(ctx);
    const listings = await this.listingService.getMyListings(sellerId);
    return listings.map((listing) => this.listingMapper.toOutput(listing));
  }

  @Mutation({ input: CreateListingInputSchema, output: ListingOutputSchema })
  async createListing(@Ctx() ctx: MarketplaceContext, @Input() data: CreateListingInput) {
    const sellerId = this.requireSellerId(ctx);
    const listing = await this.listingService.createListing(sellerId, data);
    return this.listingMapper.toOutput(listing);
  }

  @Mutation({ input: UpdateListingInputSchema, output: ListingOutputSchema })
  async updateListing(@Ctx() ctx: MarketplaceContext, @Input() data: UpdateListingInput) {
    const sellerId = this.requireSellerId(ctx);
    const listing = await this.listingService.updateListing(sellerId, data);
    return this.listingMapper.toOutput(listing);
  }

  @Mutation({ input: z.string(), output: ListingOutputSchema })
  async publishListing(@Ctx() ctx: MarketplaceContext, @Input() listingId: string) {
    const sellerId = this.requireSellerId(ctx);
    const listing = await this.listingService.publishListing(sellerId, listingId);
    return this.listingMapper.toOutput(listing);
  }

  @Mutation({ input: z.string(), output: ListingOutputSchema })
  async unlistListing(@Ctx() ctx: MarketplaceContext, @Input() listingId: string) {
    const sellerId = this.requireSellerId(ctx);
    const listing = await this.listingService.unlistListing(sellerId, listingId);
    return this.listingMapper.toOutput(listing);
  }

  @Mutation({ input: z.string(), output: z.void() })
  async deleteListing(@Ctx() ctx: MarketplaceContext, @Input() listingId: string) {
    const sellerId = this.requireSellerId(ctx);
    await this.listingService.deleteListing(sellerId, listingId);
  }

  @Query({ input: z.string(), output: z.record(z.string(), z.any()) })
  async downloadPackage(@Input() listingId: string) {
    return this.listingService.downloadPackage(listingId);
  }
}
