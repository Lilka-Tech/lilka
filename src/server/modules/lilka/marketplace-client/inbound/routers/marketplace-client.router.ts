import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import {
  BrowseListingsInputSchema,
  BrowseListingsOutputSchema,
  CreateListingInputSchema,
  ListingOutputSchema,
  MarketplaceUserOutputSchema,
  SellerProfileOutputSchema,
  UpdateListingInputSchema,
  UpdateProfileInputSchema,
} from '../dtos/marketplace-client.dtos';
import type {
  BrowseListingsInput,
  CreateListingInput,
  UpdateListingInput,
  UpdateProfileInput,
} from '../dtos/marketplace-client.dtos';
import { MarketplaceClientService } from '../../domain/services/marketplace-client.service';

@Router()
export class MarketplaceClientRouter {
  constructor(private readonly marketplaceClient: MarketplaceClientService) {}

  @Query({ input: BrowseListingsInputSchema, output: BrowseListingsOutputSchema })
  browseListings(@Input() input: BrowseListingsInput) {
    return this.marketplaceClient.browseListings('', input);
  }

  @Query({ input: z.string(), output: ListingOutputSchema })
  getListingById(@Input() id: string) {
    return this.marketplaceClient.getListingById('', id);
  }

  @Query({ output: z.array(ListingOutputSchema) })
  getMyListings() {
    return this.marketplaceClient.getMyListings('');
  }

  @Mutation({ input: CreateListingInputSchema, output: ListingOutputSchema })
  createListing(@Input() data: CreateListingInput) {
    return this.marketplaceClient.createListing('', data);
  }

  @Mutation({ input: UpdateListingInputSchema, output: ListingOutputSchema })
  updateListing(@Input() data: UpdateListingInput) {
    return this.marketplaceClient.updateListing('', data);
  }

  @Mutation({ input: z.string(), output: ListingOutputSchema })
  publishListing(@Input() id: string) {
    return this.marketplaceClient.publishListing('', id);
  }

  @Mutation({ input: z.string(), output: ListingOutputSchema })
  unlistListing(@Input() id: string) {
    return this.marketplaceClient.unlistListing('', id);
  }

  @Mutation({ input: z.string(), output: z.void() })
  deleteListing(@Input() id: string) {
    return this.marketplaceClient.deleteListing('', id);
  }

  @Query({ input: z.string(), output: z.record(z.string(), z.any()) })
  downloadPackage(@Input() id: string) {
    return this.marketplaceClient.downloadPackage('', id);
  }

  @Query({ output: MarketplaceUserOutputSchema })
  getMyProfile() {
    return this.marketplaceClient.getMyProfile('');
  }

  @Mutation({ input: UpdateProfileInputSchema, output: MarketplaceUserOutputSchema })
  updateMyProfile(@Input() data: UpdateProfileInput) {
    return this.marketplaceClient.updateMyProfile('', data);
  }

  @Query({ input: z.string(), output: SellerProfileOutputSchema })
  getSellerProfile(@Input() sellerId: string) {
    return this.marketplaceClient.getSellerProfile('', sellerId);
  }
}
