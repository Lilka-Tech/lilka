import { ForbiddenException } from '@nestjs/common';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { MarketplaceArtifactSchema } from '@/server/shared/schemas/marketplace-artifact-schemas';
import type { BrowseListingsInput, CreateListingInput, MarketplaceContext, UpdateListingInput } from '../../domain/dtos/listing.dto';
import { BrowseListingsInputSchema, CreateListingInputSchema, UpdateListingInputSchema } from '../../domain/dtos/listing.dto';
import { BrowseListingsUseCase } from '../../domain/use-cases/browse-listings.use-case';
import { CreateListingUseCase } from '../../domain/use-cases/create-listing.use-case';
import { DeleteListingUseCase } from '../../domain/use-cases/delete-listing.use-case';
import { DownloadPackageUseCase } from '../../domain/use-cases/download-package.use-case';
import { GetListingByIdUseCase } from '../../domain/use-cases/get-listing-by-id.use-case';
import { GetMyListingsUseCase } from '../../domain/use-cases/get-my-listings.use-case';
import { PublishListingUseCase } from '../../domain/use-cases/publish-listing.use-case';
import { UnlistListingUseCase } from '../../domain/use-cases/unlist-listing.use-case';
import { UpdateListingUseCase } from '../../domain/use-cases/update-listing.use-case';
import { ListingFormatter } from '../formatters/listing.formatter';
import { ListingResponseDto } from '../response-dtos/listing.response-dto';

@Router({ alias: 'listingRouter' })
export class ListingRouter {
  constructor(
    private readonly browseListingsUseCase: BrowseListingsUseCase,
    private readonly getListingByIdUseCase: GetListingByIdUseCase,
    private readonly getMyListingsUseCase: GetMyListingsUseCase,
    private readonly createListingUseCase: CreateListingUseCase,
    private readonly updateListingUseCase: UpdateListingUseCase,
    private readonly publishListingUseCase: PublishListingUseCase,
    private readonly unlistListingUseCase: UnlistListingUseCase,
    private readonly deleteListingUseCase: DeleteListingUseCase,
    private readonly downloadPackageUseCase: DownloadPackageUseCase,
    private readonly listingFormatter: ListingFormatter,
  ) {}

  private requireSellerId(ctx: MarketplaceContext): string {
    if (!ctx.sellerId) throw new ForbiddenException('Authentication required');
    return ctx.sellerId;
  }

  @Query({ input: BrowseListingsInputSchema, output: ListingResponseDto.BrowseListingsResponse })
  async browseListings(@Input() input: BrowseListingsInput) {
    const result = await this.browseListingsUseCase.execute(input);
    return {
      listings: this.listingFormatter.toListingListResponse(result.listings),
      total: result.total,
      page: result.page,
    };
  }

  @Query({ input: z.string(), output: ListingResponseDto.ListingResponse.nullable() })
  async getListingById(@Input() id: string) {
    const [listing, error] = await this.getListingByIdUseCase.execute(id);
    if (error) return null;
    if (!listing) return null;
    return this.listingFormatter.toListingResponse(listing);
  }

  @Query({ output: ListingResponseDto.ListingListResponse })
  async getMyListings(@Ctx() ctx: MarketplaceContext) {
    const sellerId = this.requireSellerId(ctx);
    const listings = await this.getMyListingsUseCase.execute(sellerId);
    return this.listingFormatter.toListingListResponse(listings);
  }

  @Mutation({ input: CreateListingInputSchema, output: ListingResponseDto.ListingResponse })
  async createListing(@Ctx() ctx: MarketplaceContext, @Input() data: CreateListingInput) {
    const sellerId = this.requireSellerId(ctx);
    const listing = await this.createListingUseCase.execute(sellerId, data);
    return this.listingFormatter.toListingResponse(listing);
  }

  @Mutation({ input: UpdateListingInputSchema, output: ListingResponseDto.ListingResponse })
  async updateListing(@Ctx() ctx: MarketplaceContext, @Input() data: UpdateListingInput) {
    const sellerId = this.requireSellerId(ctx);
    const listing = await this.updateListingUseCase.execute(sellerId, data);
    return this.listingFormatter.toListingResponse(listing);
  }

  @Mutation({ input: z.object({ id: z.string() }), output: z.object({ success: z.boolean() }) })
  async publishListing(@Ctx() ctx: MarketplaceContext, @Input() data: { id: string }) {
    const sellerId = this.requireSellerId(ctx);
    await this.publishListingUseCase.execute(sellerId, data.id);
    return { success: true };
  }

  @Mutation({ input: z.object({ id: z.string() }), output: z.object({ success: z.boolean() }) })
  async unlistListing(@Ctx() ctx: MarketplaceContext, @Input() data: { id: string }) {
    const sellerId = this.requireSellerId(ctx);
    await this.unlistListingUseCase.execute(sellerId, data.id);
    return { success: true };
  }

  @Mutation({ input: z.object({ id: z.string() }), output: z.object({ success: z.boolean() }) })
  async deleteListing(@Ctx() ctx: MarketplaceContext, @Input() data: { id: string }) {
    const sellerId = this.requireSellerId(ctx);
    await this.deleteListingUseCase.execute(sellerId, data.id);
    return { success: true };
  }

  @Query({ input: z.string(), output: MarketplaceArtifactSchema })
  async downloadPackage(@Input() listingId: string) {
    return this.downloadPackageUseCase.execute(listingId);
  }
}
