import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { MarketplaceContract } from '../../domain/contracts/marketplace.contract';
import type { BrowseListingsInput, InstallPackageInput, PublishListingInput, SearchListingsInput } from '../../domain/types/marketplace.types';
import { MarketplaceResponseDto } from '../response-dtos/marketplace.response-dto';

/**
 * tRPC router exposing the marketplace proxy to lilka's AppRouter.
 * All procedures delegate to `MarketplaceContract`, which is implemented
 * by `MarketplaceHttpAdapter` (HTTP calls to the standalone marketplace).
 */
@Router({ alias: 'marketplaceRouter' })
export class MarketplaceRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly marketplace: MarketplaceContract,
  ) {}

  @Query({
    input: MarketplaceResponseDto.BrowseListingsInput,
    output: MarketplaceResponseDto.BrowseListingsOutput,
  })
  async listListings(@Input() input: BrowseListingsInput) {
    this.logger.info(`marketplaceRouter.listListings input=${JSON.stringify(input)}`);
    try {
      const result = await this.marketplace.listListings(input);
      this.logger.info(`marketplaceRouter.listListings completed total=${result.total}`);
      return result;
    } catch (err) {
      this.logger.error(`marketplaceRouter.listListings error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: MarketplaceResponseDto.SearchListingsInput,
    output: MarketplaceResponseDto.SearchListingsOutput,
  })
  async searchListings(@Input() input: SearchListingsInput) {
    this.logger.info(`marketplaceRouter.searchListings input=${JSON.stringify(input)}`);
    try {
      const result = await this.marketplace.searchListings(input);
      this.logger.info(`marketplaceRouter.searchListings completed total=${result.total}`);
      return result;
    } catch (err) {
      this.logger.error(`marketplaceRouter.searchListings error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: z.string(),
    output: MarketplaceResponseDto.ListingDetail,
  })
  async getListing(@Input() listingId: string) {
    this.logger.info(`marketplaceRouter.getListing input=${JSON.stringify({ listingId })}`);
    try {
      const result = await this.marketplace.getListing(listingId);
      this.logger.info('marketplaceRouter.getListing completed');
      return result;
    } catch (err) {
      this.logger.error(`marketplaceRouter.getListing error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MarketplaceResponseDto.PublishListingInput,
    output: MarketplaceResponseDto.PublishListingOutput,
  })
  async publishListing(@Input() input: PublishListingInput) {
    this.logger.info(`marketplaceRouter.publishListing type=${input.type} title=${input.title}`);
    try {
      const result = await this.marketplace.publishListing(input);
      this.logger.info(`marketplaceRouter.publishListing completed id=${result.id}`);
      return result;
    } catch (err) {
      this.logger.error(`marketplaceRouter.publishListing error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MarketplaceResponseDto.InstallPackageInput,
    output: MarketplaceResponseDto.InstallPackageOutput,
  })
  async installPackage(@Input() input: InstallPackageInput) {
    this.logger.info(`marketplaceRouter.installPackage input=${JSON.stringify(input)}`);
    try {
      const result = await this.marketplace.installPackage(input);
      this.logger.info(`marketplaceRouter.installPackage completed success=${result.success}`);
      return result;
    } catch (err) {
      this.logger.error(`marketplaceRouter.installPackage error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
