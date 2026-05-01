import { z } from 'zod';

export type { UpdateProfileInput } from '@/server/shared/schemas/marketplace-schemas';
export { UpdateProfileInputSchema } from '@/server/shared/schemas/marketplace-schemas';

export const MarketplaceUserCreatePayloadSchema = z.object({
  auth0Id: z.string(),
  displayName: z.string(),
  email: z.string(),
  avatarUrl: z.string().nullable(),
  bio: z.string().nullable(),
});
export type MarketplaceUserCreatePayload = z.infer<typeof MarketplaceUserCreatePayloadSchema>;
