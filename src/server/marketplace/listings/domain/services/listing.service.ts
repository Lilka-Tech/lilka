import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  BrowseListingsInput,
  CreateListingInput,
  UpdateListingInput,
} from '@/server/shared/domain/schemas';
import { LilkaPackageSchema } from '@/server/shared/domain/schemas';
import { ListingEntity } from '../entities/listing.entity';
import { ListingsRepository } from '../repositories/listings.repository';

@Injectable()
export class ListingService {
  constructor(private readonly listingsRepository: ListingsRepository) {}

  async createListing(sellerId: string, data: CreateListingInput): Promise<ListingEntity> {
    const draft = this.listingsRepository.createDraft({
      sellerId,
      type: data.type,
      title: data.title,
      description: data.description,
      tags: data.tags ?? [],
      price: data.price ?? 0,
      currency: data.currency ?? 'usd',
      packageJson: data.packageJson,
      status: 'draft',
    });
    const saved = await this.listingsRepository.save(draft);
    return this.findWithSeller(saved.id);
  }

  async updateListing(sellerId: string, data: UpdateListingInput): Promise<ListingEntity> {
    const listing = await this.listingsRepository.findById(data.id);
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.sellerId !== sellerId) throw new ForbiddenException('Forbidden');
    if (data.title !== undefined) listing.title = data.title;
    if (data.description !== undefined) listing.description = data.description;
    if (data.tags !== undefined) listing.tags = data.tags;
    if (data.price !== undefined) listing.price = data.price;
    if (data.packageJson !== undefined) listing.packageJson = data.packageJson;
    await this.listingsRepository.save(listing);
    return this.findWithSeller(listing.id);
  }

  async publishListing(sellerId: string, listingId: string): Promise<ListingEntity> {
    const listing = await this.listingsRepository.findById(listingId);
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.sellerId !== sellerId) throw new ForbiddenException('Forbidden');
    const parseResult = LilkaPackageSchema.safeParse(listing.packageJson);
    if (!parseResult.success) {
      throw new BadRequestException(`Invalid package: ${parseResult.error.message}`);
    }
    if (parseResult.data.type !== listing.type) {
      throw new BadRequestException(
        `Package type "${parseResult.data.type}" does not match listing type "${listing.type}"`,
      );
    }
    listing.status = 'published';
    listing.publishedAt = new Date();
    await this.listingsRepository.save(listing);
    return this.findWithSeller(listing.id);
  }

  async unlistListing(sellerId: string, listingId: string): Promise<ListingEntity> {
    const listing = await this.listingsRepository.findById(listingId);
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.sellerId !== sellerId) throw new ForbiddenException('Forbidden');
    listing.status = 'unlisted';
    await this.listingsRepository.save(listing);
    return this.findWithSeller(listing.id);
  }

  private async findWithSeller(id: string): Promise<ListingEntity> {
    const listing = await this.listingsRepository.findByIdWithSeller(id);
    if (!listing) throw new NotFoundException('Listing not found');
    return listing;
  }

  async deleteListing(sellerId: string, listingId: string): Promise<void> {
    const listing = await this.listingsRepository.findById(listingId);
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.sellerId !== sellerId) throw new ForbiddenException('Forbidden');
    if (listing.status === 'published')
      throw new BadRequestException('Cannot delete a published listing. Unlist it first.');
    await this.listingsRepository.delete(listingId);
  }

  async downloadPackage(listingId: string): Promise<Record<string, any>> {
    const listing = await this.listingsRepository.findById(listingId);
    if (!listing) throw new NotFoundException('Listing not found');
    await this.listingsRepository.incrementDownloadCount(listingId);
    return listing.packageJson;
  }

  async browseListings(
    input: BrowseListingsInput,
  ): Promise<{ listings: ListingEntity[]; total: number; page: number }> {
    const page = input.page ?? 1;
    const limit = input.limit ?? 20;
    const { listings, total } = await this.listingsRepository.browsePublished({
      type: input.type,
      page,
      limit,
    });
    return { listings, total, page };
  }

  async getMyListings(sellerId: string): Promise<ListingEntity[]> {
    return this.listingsRepository.findBySellerId(sellerId);
  }

  async getListingById(listingId: string): Promise<ListingEntity> {
    const listing = await this.listingsRepository.findByIdWithSeller(listingId);
    if (!listing) throw new NotFoundException('Listing not found');
    return listing;
  }
}
