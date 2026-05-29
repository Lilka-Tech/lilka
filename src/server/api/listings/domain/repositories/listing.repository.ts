import type { BrowseListingsFilter } from '../../inbound/dtos/listing.dto';
import type { ListingEntity } from '../entities/listing.entity';

export abstract class ListingRepository {
  abstract findById(id: string): Promise<ListingEntity | null>;
  abstract findByIdWithSeller(id: string): Promise<ListingEntity | null>;
  abstract findPublishedByIdWithSeller(id: string): Promise<ListingEntity | null>;
  abstract findBySellerId(sellerId: string): Promise<ListingEntity[]>;
  abstract createDraft(data: Partial<ListingEntity>): ListingEntity;
  abstract save(listing: ListingEntity): Promise<ListingEntity>;
  abstract delete(id: string): Promise<void>;
  abstract incrementDownloadCount(id: string): Promise<void>;
  abstract browsePublished(filter: BrowseListingsFilter): Promise<{ listings: ListingEntity[]; total: number }>;
  abstract countPublishedBySeller(sellerId: string): Promise<number>;
}
