import { ForbiddenException } from '@nestjs/common';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { MarketplaceContextData } from '../../../users/inbound/middlewares/marketplace-trpc.context';
import { GetOrCreateUserUseCase } from '../../../users/domain/use-cases/get-or-create-user.use-case';
import {
  BrowseListingsInputSchema,
  BrowseListingsOutputSchema,
  CreateListingInputSchema,
  ListingIdInputSchema,
  ListingMutationInputSchema,
  ListingOutputSchema,
  MarketplaceArtifactSchema,
  MutationSuccessSchema,
  UpdateListingInputSchema,
  type BrowseListingsInput,
  type CreateListingInput,
  type ListingMutationInput,
  type ListingOutput,
  type UpdateListingInput,
} from '../dtos/listing.dto';
import { BrowseListingsUseCase } from '../../domain/use-cases/browse-listings.use-case';
import { CreateListingUseCase } from '../../domain/use-cases/create-listing.use-case';
import { DeleteListingUseCase } from '../../domain/use-cases/delete-listing.use-case';
import { DownloadPackageUseCase } from '../../domain/use-cases/download-package.use-case';
import { GetListingByIdUseCase } from '../../domain/use-cases/get-listing-by-id.use-case';
import { GetMyListingsUseCase } from '../../domain/use-cases/get-my-listings.use-case';
import { PublishListingUseCase } from '../../domain/use-cases/publish-listing.use-case';
import { UnlistListingUseCase } from '../../domain/use-cases/unlist-listing.use-case';
import { UpdateListingUseCase } from '../../domain/use-cases/update-listing.use-case';
import type { ListingEntity } from '../../domain/entities/listing.entity';

function toOutput(listing: ListingEntity): ListingOutput {
  return {
    id: listing.id,
    publisherId: listing.sellerId,
    publisherName: listing.seller?.displayName ?? '',
    publisherAvatarUrl: listing.seller?.avatarUrl ?? null,
    type: listing.type as ListingOutput['type'],
    title: listing.title,
    description: listing.description,
    tags: listing.tags,
    price: listing.price,
    currency: listing.currency,
    status: listing.status as ListingOutput['status'],
    downloadCount: listing.downloadCount,
    createdAt: listing.createdAt instanceof Date ? listing.createdAt.toISOString() : String(listing.createdAt),
    publishedAt: listing.publishedAt instanceof Date ? listing.publishedAt.toISOString() : listing.publishedAt ? String(listing.publishedAt) : null,
  };
}

@Router()
export class ListingRouter {
  constructor(
    @InjectPinoLogger(ListingRouter.name)
    private readonly logger: PinoLogger,
    private readonly browseListingsUseCase: BrowseListingsUseCase,
    private readonly getListingByIdUseCase: GetListingByIdUseCase,
    private readonly getMyListingsUseCase: GetMyListingsUseCase,
    private readonly createListingUseCase: CreateListingUseCase,
    private readonly updateListingUseCase: UpdateListingUseCase,
    private readonly publishListingUseCase: PublishListingUseCase,
    private readonly unlistListingUseCase: UnlistListingUseCase,
    private readonly deleteListingUseCase: DeleteListingUseCase,
    private readonly downloadPackageUseCase: DownloadPackageUseCase,
    private readonly getOrCreateUserUseCase: GetOrCreateUserUseCase,
  ) {}

  @Query({ input: BrowseListingsInputSchema, output: BrowseListingsOutputSchema })
  async browseListings(@Input() input: BrowseListingsInput) {
    this.logger.info('Browsing listings');
    const result = await this.browseListingsUseCase.execute(input);
    return { listings: result.listings.map(toOutput), total: result.total, page: input.page };
  }

  @Query({ input: ListingIdInputSchema, output: ListingOutputSchema.nullable() })
  async getListingById(@Input() id: string) {
    this.logger.info(`Getting listing id=${id}`);
    const [listing, error] = await this.getListingByIdUseCase.executePublic(id);
    if (error || !listing) return null;
    return toOutput(listing);
  }

  @Query({ output: ListingOutputSchema.array() })
  async getMyListings(@Ctx() ctx: MarketplaceContextData) {
    this.logger.info('Getting my listings');
    const userId = await this.requireUserId(ctx);
    const listings = await this.getMyListingsUseCase.execute(userId);
    return listings.map(toOutput);
  }

  @Mutation({ input: CreateListingInputSchema, output: ListingOutputSchema })
  async createListing(@Ctx() ctx: MarketplaceContextData, @Input() data: CreateListingInput) {
    this.logger.info('Creating listing');
    const userId = await this.requireUserId(ctx);
    const listing = await this.createListingUseCase.execute(userId, data);
    return toOutput(listing);
  }

  @Mutation({ input: UpdateListingInputSchema, output: ListingOutputSchema })
  async updateListing(@Ctx() ctx: MarketplaceContextData, @Input() data: UpdateListingInput) {
    this.logger.info(`Updating listing id=${data.id}`);
    const userId = await this.requireUserId(ctx);
    const listing = await this.updateListingUseCase.execute(userId, data);
    return toOutput(listing);
  }

  @Mutation({ input: ListingMutationInputSchema, output: MutationSuccessSchema })
  async publishListing(@Ctx() ctx: MarketplaceContextData, @Input() data: ListingMutationInput) {
    this.logger.info(`Publishing listing id=${data.id}`);
    const userId = await this.requireUserId(ctx);
    await this.publishListingUseCase.execute(userId, data.id);
    return { success: true };
  }

  @Mutation({ input: ListingMutationInputSchema, output: MutationSuccessSchema })
  async unlistListing(@Ctx() ctx: MarketplaceContextData, @Input() data: ListingMutationInput) {
    this.logger.info(`Unlisting listing id=${data.id}`);
    const userId = await this.requireUserId(ctx);
    await this.unlistListingUseCase.execute(userId, data.id);
    return { success: true };
  }

  @Mutation({ input: ListingMutationInputSchema, output: MutationSuccessSchema })
  async deleteListing(@Ctx() ctx: MarketplaceContextData, @Input() data: ListingMutationInput) {
    this.logger.info(`Deleting listing id=${data.id}`);
    const userId = await this.requireUserId(ctx);
    await this.deleteListingUseCase.execute(userId, data.id);
    return { success: true };
  }

  @Query({ input: ListingIdInputSchema, output: MarketplaceArtifactSchema })
  async downloadPackage(@Ctx() ctx: MarketplaceContextData, @Input() listingId: string) {
    this.logger.info(`Downloading package listing=${listingId}`);
    const userId = ctx.externalIdentity ? (await this.resolveUserId(ctx)) : null;
    return this.downloadPackageUseCase.execute(listingId, userId);
  }

  private async resolveUserId(ctx: MarketplaceContextData): Promise<string | null> {
    if (!ctx.externalIdentity) return null;
    const user = await this.getOrCreateUserUseCase.execute(ctx.externalIdentity, ctx.displayName, ctx.email, ctx.avatarUrl);
    return user.id;
  }

  private async requireUserId(ctx: MarketplaceContextData): Promise<string> {
    const userId = await this.resolveUserId(ctx);
    if (!userId) throw new ForbiddenException('Authentication required');
    return userId;
  }
}
