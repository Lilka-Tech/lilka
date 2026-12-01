import { z } from 'zod';
import { ResolvedIconSchema } from '@/server/shared/schemas/appearance-schemas';
import { createEntitySchemas } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { AppearanceIconEntity } from '../../domain/entities/appearance-icon.entity';

export const AppearanceIconSchemas = createEntitySchemas(AppearanceIconEntity, {
  omitFromCreate: ['id', 'createdAt', 'updatedAt'],
  omitFromUpdate: ['id', 'createdAt', 'updatedAt'],
});

export const AppearanceIconResponseSchema = AppearanceIconSchemas.full;
export const AppearanceIconListResponseSchema = z.array(AppearanceIconResponseSchema);

export const AppearanceIconIdInputSchema = z.object({
  expectedMarketplaceId: z.string().min(1).optional(),
  id: UuidSchema,
});

export const SearchMarketplaceAppearanceIconsInputSchema = z.object({
  query: z.string().trim().min(1).max(120),
  limit: z.number().int().min(1).max(50).default(20),
});

export const InstallMarketplaceAppearanceIconInputSchema = z.object({
  marketplaceId: z.string().trim().min(1),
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

export const ResolvedAppearanceIconSchema = ResolvedIconSchema;

export const ResolvedAppearanceIconListResponseSchema = z.array(ResolvedAppearanceIconSchema);

export const DeleteAppearanceIconResponseSchema = z.object({
  success: z.boolean(),
});

export const SaveAppearanceIconInputSchema = z.object({
  id: UuidSchema.nullable().optional(),
  marketplaceId: z.string().trim().min(1).nullable().optional(),
  activate: z.boolean().optional(),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().nullable().optional(),
  definition: z.record(z.string(), z.unknown()),
  assets: z.record(z.string(), z.string()),
  fallback: z.record(z.string(), z.unknown()).nullable().optional(),
});

export type AppearanceIconIdInput = z.infer<typeof AppearanceIconIdInputSchema>;
export type SaveAppearanceIconInput = z.infer<typeof SaveAppearanceIconInputSchema>;
export type SearchMarketplaceAppearanceIconsInput = z.infer<typeof SearchMarketplaceAppearanceIconsInputSchema>;
export type InstallMarketplaceAppearanceIconInput = z.infer<typeof InstallMarketplaceAppearanceIconInputSchema>;
export type PublishMarketplaceAppearanceIconInput = z.infer<typeof PublishMarketplaceAppearanceIconInputSchema>;
export type ResolveAppearanceIconsInput = z.infer<typeof ResolveAppearanceIconsInputSchema>;
