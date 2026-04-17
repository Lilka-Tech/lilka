import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { BrowseListingsInput, CreateListingInput, UpdateListingInput } from '@/server/shared/schemas';
import { LilkaPackageSchema } from '@/server/shared/schemas';
import { ListingEntity } from '../entities/listing.entity';

@Injectable()
export class ListingService {
  constructor(
    @InjectRepository(ListingEntity)
    private readonly repository: Repository<ListingEntity>,
  ) {}

  async createListing(sellerId: string, data: CreateListingInput): Promise<ListingEntity> {
    const listing = this.repository.create({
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
    return this.repository.save(listing);
  }

  async updateListing(sellerId: string, data: UpdateListingInput): Promise<ListingEntity> {
    const listing = await this.repository.findOne({ where: { id: data.id } });
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.sellerId !== sellerId) throw new ForbiddenException('Forbidden');
    if (data.title !== undefined) listing.title = data.title;
    if (data.description !== undefined) listing.description = data.description;
    if (data.tags !== undefined) listing.tags = data.tags;
    if (data.price !== undefined) listing.price = data.price;
    if (data.packageJson !== undefined) listing.packageJson = data.packageJson;
    return this.repository.save(listing);
  }

  async publishListing(sellerId: string, listingId: string): Promise<ListingEntity> {
    const listing = await this.repository.findOne({ where: { id: listingId } });
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.sellerId !== sellerId) throw new ForbiddenException('Forbidden');
    const parseResult = LilkaPackageSchema.safeParse(listing.packageJson);
    if (!parseResult.success) {
      throw new BadRequestException(`Invalid package: ${parseResult.error.message}`);
    }
    if (parseResult.data.type !== listing.type) {
      throw new BadRequestException(`Package type "${parseResult.data.type}" does not match listing type "${listing.type}"`);
    }
    listing.status = 'published';
    listing.publishedAt = new Date();
    return this.repository.save(listing);
  }

  async unlistListing(sellerId: string, listingId: string): Promise<ListingEntity> {
    const listing = await this.repository.findOne({ where: { id: listingId } });
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.sellerId !== sellerId) throw new ForbiddenException('Forbidden');
    listing.status = 'unlisted';
    return this.repository.save(listing);
  }

  async deleteListing(sellerId: string, listingId: string): Promise<void> {
    const listing = await this.repository.findOne({ where: { id: listingId } });
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.sellerId !== sellerId) throw new ForbiddenException('Forbidden');
    if (listing.status === 'published') throw new BadRequestException('Cannot delete a published listing. Unlist it first.');
    await this.repository.delete(listingId);
  }

  // biome-ignore lint/suspicious/noExplicitAny: arbitrary JSON package payload
  async downloadPackage(listingId: string): Promise<Record<string, any>> {
    const listing = await this.repository.findOne({ where: { id: listingId } });
    if (!listing) throw new NotFoundException('Listing not found');
    listing.downloadCount += 1;
    await this.repository.save(listing);
    return listing.packageJson;
  }

  async browseListings(input: BrowseListingsInput): Promise<{ listings: ListingEntity[]; total: number; page: number }> {
    // biome-ignore lint/suspicious/noExplicitAny: dynamic TypeORM where clause built at runtime
    const where: any = { status: 'published' };
    if (input.type) where.type = input.type;
    const [listings, total] = await Promise.all([
      this.repository.find({
        where,
        skip: ((input.page ?? 1) - 1) * (input.limit ?? 20),
        take: input.limit ?? 20,
        relations: ['seller'],
      }),
      this.repository.count({ where }),
    ]);
    return { listings, total, page: input.page ?? 1 };
  }

  async getMyListings(sellerId: string): Promise<ListingEntity[]> {
    return this.repository.find({ where: { sellerId } });
  }

  async getListingById(listingId: string): Promise<ListingEntity> {
    const listing = await this.repository.findOne({
      where: { id: listingId },
      relations: ['seller'],
    });
    if (!listing) throw new NotFoundException('Listing not found');
    return listing;
  }
}
