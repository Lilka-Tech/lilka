import { createEntitySchemas } from 'typeorm-zod';
import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { AppearanceIconEntity } from '../../domain/entities/appearance-icon.entity';

export const AppearanceIconSchemas = createEntitySchemas(AppearanceIconEntity, {
  omitFromCreate: ['id', 'createdAt', 'updatedAt'],
  omitFromUpdate: ['id', 'createdAt', 'updatedAt'],
});

export const AppearanceIconResponseSchema = AppearanceIconSchemas.full;
export const AppearanceIconListResponseSchema = z.array(AppearanceIconResponseSchema);

export const AppearanceIconIdInputSchema = z.object({
  id: UuidSchema,
});

export const SearchMarketplaceAppearanceIconsInputSchema = z.object({
  query: z.string().trim().min(1).max(120),
  limit: z.number().int().min(1).max(50).default(20),
});

export const InstallMarketplaceAppearanceIconInputSchema = z.object({
  marketplaceId: UuidSchema,
  activate: z.boolean(),
});

export const PublishMarketplaceAppearanceIconInputSchema = AppearanceIconIdInputSchema;

export const MarketplaceAppearanceIconResponseSchema = z.object({
  marketplaceId: z.string().min(1),
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  definition: z.record(z.string(), z.unknown()),
  assets: z.record(z.string(), z.string()),
  fallback: z.record(z.string(), z.unknown()).nullable().optional(),
});

export const MarketplaceAppearanceIconListResponseSchema = z.array(MarketplaceAppearanceIconResponseSchema);

export const ResolveAppearanceIconInputSchema = z.object({
  kind: z.enum(['file', 'folder']),
  name: z.string().min(1),
  extension: z.string().optional(),
  path: z.string().optional(),
  expanded: z.boolean().optional(),
  languageId: z.string().optional(),
});

export const ResolveAppearanceIconsInputSchema = z.object({
  icons: z.array(ResolveAppearanceIconInputSchema).min(1).max(500),
});

export const ResolvedAppearanceIconSchema = z.object({
  type: z.enum(['asset', 'fallback']),
  src: z.string().optional(),
  label: z.string(),
});

export const ResolvedAppearanceIconListResponseSchema = z.array(ResolvedAppearanceIconSchema);

export const DeleteAppearanceIconResponseSchema = z.object({
  success: z.boolean(),
});

export type AppearanceIconIdInput = z.infer<typeof AppearanceIconIdInputSchema>;
export type SearchMarketplaceAppearanceIconsInput = z.infer<typeof SearchMarketplaceAppearanceIconsInputSchema>;
export type InstallMarketplaceAppearanceIconInput = z.infer<typeof InstallMarketplaceAppearanceIconInputSchema>;
export type PublishMarketplaceAppearanceIconInput = z.infer<typeof PublishMarketplaceAppearanceIconInputSchema>;
export type ResolveAppearanceIconsInput = z.infer<typeof ResolveAppearanceIconsInputSchema>;
