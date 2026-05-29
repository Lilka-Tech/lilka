import { z } from 'zod';

export const UpdateProfileInputSchema = z.object({
  displayName: z.string().min(1).optional(),
  bio: z.string().nullable().optional(),
  avatarUrl: z.string().url().nullable().optional(),
});
export type UpdateProfileInput = z.infer<typeof UpdateProfileInputSchema>;

export const UpdatePreferencesInputSchema = z.object({
  toolExecutionMode: z.enum(['auto', 'manual']).optional(),
  enableStreaming: z.boolean().optional(),
  defaultTemperature: z.number().min(0).max(2).optional(),
  defaultMaxTokens: z.number().int().positive().nullable().optional(),
  defaultTopP: z.number().min(0).max(1).nullable().optional(),
  defaultPresencePenalty: z.number().min(-2).max(2).nullable().optional(),
  defaultFrequencyPenalty: z.number().min(-2).max(2).nullable().optional(),
  defaultTimeout: z.number().int().positive().optional(),
  preferences: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type UpdatePreferencesInput = z.infer<typeof UpdatePreferencesInputSchema>;

export const UserResponseSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  email: z.string(),
  avatarUrl: z.string().nullable(),
  bio: z.string().nullable(),
});

export const UserPreferencesResponseSchema = z.object({
  toolExecutionMode: z.string(),
  enableStreaming: z.boolean(),
  defaultTemperature: z.number(),
  defaultMaxTokens: z.number().nullable(),
  defaultTopP: z.number().nullable(),
  defaultPresencePenalty: z.number().nullable(),
  defaultFrequencyPenalty: z.number().nullable(),
  defaultTimeout: z.number(),
  preferences: z.record(z.string(), z.unknown()).nullable(),
});

export const SellerProfileResponseSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  bio: z.string().nullable(),
  listingsCount: z.number(),
});
