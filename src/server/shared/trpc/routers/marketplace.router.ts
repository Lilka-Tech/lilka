import { t, publicProcedure } from "../trpc-instance";
import { MarketplaceResponseDto } from "@/server/lilka/marketplace-proxy/inbound/response-dtos/marketplace.response-dto";
import { z } from "zod";

export const marketplaceRouter = t.router({
  listListings: publicProcedure
    .input(MarketplaceResponseDto.BrowseListingsInput)
    .output(MarketplaceResponseDto.BrowseListingsOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  searchListings: publicProcedure
    .input(MarketplaceResponseDto.SearchListingsInput)
    .output(MarketplaceResponseDto.SearchListingsOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  getListing: publicProcedure
    .input(z.string())
    .output(MarketplaceResponseDto.ListingDetail)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  publishListing: publicProcedure
    .input(MarketplaceResponseDto.PublishListingInput)
    .output(MarketplaceResponseDto.PublishListingOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  installPackage: publicProcedure
    .input(MarketplaceResponseDto.InstallPackageInput)
    .output(MarketplaceResponseDto.InstallPackageOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
