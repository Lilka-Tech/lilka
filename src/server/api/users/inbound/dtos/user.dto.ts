import { z } from 'zod';

export const UpdateProfileInputSchema = z.object({
  displayName: z.string().min(1).optional(),
  bio: z.string().nullable().optional(),
  avatarUrl: z.string().url().nullable().optional(),
});
export type UpdateProfileInput = z.infer<typeof UpdateProfileInputSchema>;

export const UpdatePreferencesInputSchema = z.object({
  expectedRevision: z.number().int().nonnegative().optional(),
  defaultTemperature: z.number().min(0).max(2).optional(),
  defaultTopP: z.number().min(0).max(1).nullable().optional(),
  defaultPresencePenalty: z.number().min(-2).max(2).nullable().optional(),
  defaultFrequencyPenalty: z.number().min(-2).max(2).nullable().optional(),
  defaultTimeout: z.number().int().positive().optional(),
  preferences: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type UpdatePreferencesInput = z.infer<typeof UpdatePreferencesInputSchema>;

export const SellerProfileInputSchema = z.string();
export type SellerProfileInput = z.infer<typeof SellerProfileInputSchema>;

export const UserResponseSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  email: z.string(),
  avatarUrl: z.string().nullable(),
  bio: z.string().nullable(),
});

export const UserPreferencesResponseSchema = z.object({
  revision: z.number().int().nonnegative(),
  defaultTemperature: z.number(),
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

const UserMemoryProfileSchema = z.object({
  content: z.string().max(100_000),
  active: z.boolean(),
  version: z.number().int().positive(),
  source: z.string().nullable().optional(),
});
const UserMemoryEntrySchema = z.object({
  ref: z.string().min(1),
  title: z.string().min(1).max(200),
  content: z.string().min(1).max(50_000),
  tags: z.array(z.string()).nullable().optional(),
  active: z.boolean(),
  source: z.string().nullable().optional(),
  updatedAt: z.string(),
});
export const UserMemorySnapshotSchema = z.object({
  profile: UserMemoryProfileSchema.nullable(),
  entries: z.array(UserMemoryEntrySchema).max(10_000),
  scopeSetting: z
    .object({ enabled: z.boolean(), maxContextEntries: z.number().int().positive(), config: z.record(z.string(), z.unknown()).nullable().optional() })
    .nullable(),
});
export const UserMemoryResponseSchema = z.object({ revision: z.number().int().nonnegative(), snapshot: UserMemorySnapshotSchema });
export const UpdateUserMemoryInputSchema = z.object({ expectedRevision: z.number().int().nonnegative(), snapshot: UserMemorySnapshotSchema });
export type UpdateUserMemoryInput = z.infer<typeof UpdateUserMemoryInputSchema>;
