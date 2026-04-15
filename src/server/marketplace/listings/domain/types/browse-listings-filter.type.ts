import type { ListingEntity } from '../entities/listing.entity';

export type BrowseListingsFilter = {
  type?: ListingEntity['type'];
  page: number;
  limit: number;
};
