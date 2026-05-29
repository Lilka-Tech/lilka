import { z } from 'zod';

export const AppearanceThemePayloadSchema = z.object({
  marketplaceId: z.string().optional(),
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  tokens: z.record(z.string(), z.string()),
  background: z.record(z.string(), z.unknown()).nullable().optional(),
  ui: z.record(z.string(), z.unknown()).nullable().optional(),
  editor: z.record(z.string(), z.unknown()).nullable().optional(),
  preview: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type AppearanceThemePayload = z.infer<typeof AppearanceThemePayloadSchema>;

export const AppearanceThemeResponseSchema = AppearanceThemePayloadSchema.extend({
  id: z.string(),
  marketplaceId: z.string(),
});

export const AppearanceIconPayloadSchema = z.object({
  marketplaceId: z.string().optional(),
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  definition: z.record(z.string(), z.unknown()),
  assets: z.record(z.string(), z.string()),
  fallback: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type AppearanceIconPayload = z.infer<typeof AppearanceIconPayloadSchema>;

export const AppearanceIconResponseSchema = AppearanceIconPayloadSchema.extend({
  id: z.string(),
  marketplaceId: z.string(),
});

export const BrowseAppearanceInputSchema = z.object({
  query: z.string().optional().default(''),
  limit: z.number().int().min(1).max(100).default(50),
});
export type BrowseAppearanceInput = z.infer<typeof BrowseAppearanceInputSchema>;
