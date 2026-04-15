import { z } from 'zod';

export const UpdateProfileInputSchema = z.object({
  displayName: z.string().min(1).optional(),
  bio: z.string().optional(),
  avatarUrl: z.string().url().nullable().optional(),
});

export type UpdateProfileInput = z.infer<typeof UpdateProfileInputSchema>;

// Backward-compat re-exports — canonical definitions now in inbound/response-dtos/
import { MarketplaceUserResponseDto } from '../../inbound/response-dtos/marketplace-user.response-dto';
export const MarketplaceUserOutputSchema = MarketplaceUserResponseDto.MarketplaceUserResponse;
export const SellerProfileOutputSchema = MarketplaceUserResponseDto.SellerProfileResponse;
export type MarketplaceUserOutput = z.infer<
  typeof MarketplaceUserResponseDto.MarketplaceUserResponse
>;
export type SellerProfileOutput = z.infer<typeof MarketplaceUserResponseDto.SellerProfileResponse>;
