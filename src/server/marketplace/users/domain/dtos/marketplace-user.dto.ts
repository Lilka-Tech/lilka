import { z } from 'zod';

export const UpdateProfileInputSchema = z.object({
  displayName: z.string().min(1).optional(),
  bio: z.string().optional(),
  avatarUrl: z.string().url().nullable().optional(),
});

export type UpdateProfileInput = z.infer<typeof UpdateProfileInputSchema>;

export const MarketplaceUserCreatePayloadSchema = z.object({
  auth0Id: z.string(),
  displayName: z.string(),
  email: z.string(),
  avatarUrl: z.string().nullable(),
  bio: z.string().nullable(),
});
export type MarketplaceUserCreatePayload = z.infer<typeof MarketplaceUserCreatePayloadSchema>;
