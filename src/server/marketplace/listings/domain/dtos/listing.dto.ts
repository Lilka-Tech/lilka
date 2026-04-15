import { z } from 'zod';

export const CreateListingInputSchema = z.object({
  type: z.enum(['agency', 'agent', 'skill']),
  title: z.string().min(1).max(200),
  description: z.string().min(1),
  tags: z.array(z.string()).max(10).default([]),
  price: z.number().int().min(0).default(0),
  currency: z.string().default('usd'),
  packageJson: z.record(z.string(), z.any()),
});

export const UpdateListingInputSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).max(200).optional(),
  description: z.string().min(1).optional(),
  tags: z.array(z.string()).max(10).optional(),
  price: z.number().int().min(0).optional(),
  packageJson: z.record(z.string(), z.any()).optional(),
});

export const BrowseListingsInputSchema = z.object({
  page: z.number().int().min(1).default(1),
  limit: z.number().int().min(1).max(50).default(20),
  type: z.enum(['agency', 'agent', 'skill']).optional(),
  tag: z.string().optional(),
});

export const UpdateProfileInputSchema = z.object({
  displayName: z.string().min(1).optional(),
  bio: z.string().optional(),
  avatarUrl: z.string().url().nullable().optional(),
});

export type CreateListingInput = z.infer<typeof CreateListingInputSchema>;
export type UpdateListingInput = z.infer<typeof UpdateListingInputSchema>;
export type BrowseListingsInput = z.infer<typeof BrowseListingsInputSchema>;
export type UpdateProfileInput = z.infer<typeof UpdateProfileInputSchema>;

// Backward-compat re-exports — canonical definitions now in inbound/response-dtos/
import { ListingResponseDto } from '../../inbound/response-dtos/listing.response-dto';
export const ListingOutputSchema = ListingResponseDto.ListingResponse;
export const BrowseListingsOutputSchema = ListingResponseDto.BrowseListingsResponse;
export const MarketplaceUserOutputSchema = ListingResponseDto.MarketplaceUserResponse;
export const SellerProfileOutputSchema = ListingResponseDto.SellerProfileResponse;
export type ListingOutput = z.infer<typeof ListingResponseDto.ListingResponse>;
export type BrowseListingsOutput = z.infer<typeof ListingResponseDto.BrowseListingsResponse>;
export type MarketplaceUserOutput = z.infer<typeof ListingResponseDto.MarketplaceUserResponse>;
export type SellerProfileOutput = z.infer<typeof ListingResponseDto.SellerProfileResponse>;
