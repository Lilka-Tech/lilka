import { z } from 'zod';

export const FreeSetupDescriptionSchema = z.object({
  apiKeys: z.array(
    z.object({
      provider: z.string(),
      displayName: z.string(),
      keyCreationUrl: z.string(),
      configured: z.boolean(),
      keyless: z.boolean().optional(),
      requiresAccountId: z.boolean().optional(),
    }),
  ),
});

export const ApplyFreeApiKeySchema = z.object({
  provider: z.string().min(1),
  apiKey: z.string().min(1),
  accountId: z.string().trim().min(1).optional(),
});
export const ApplyFreeApiKeyResponseSchema = z.object({ configured: z.boolean() });

export type ApplyFreeApiKeyInput = z.infer<typeof ApplyFreeApiKeySchema>;
