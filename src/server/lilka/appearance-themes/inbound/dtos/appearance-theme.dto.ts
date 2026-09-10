import { z } from 'zod';
import { createEntitySchemas } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';

export const AppearanceThemeSchemas = createEntitySchemas(AppearanceThemeEntity, {
  omitFromCreate: ['id', 'createdAt', 'updatedAt'],
  omitFromUpdate: ['id', 'createdAt', 'updatedAt'],
});

export const AppearanceThemeResponseSchema = AppearanceThemeSchemas.full;
export const AppearanceThemeListResponseSchema = z.array(AppearanceThemeResponseSchema);

export const AppearanceThemeIdInputSchema = z.object({
  expectedMarketplaceId: z.string().min(1).optional(),
  id: UuidSchema,
});

export const SaveAppearanceThemeInputSchema = z.object({
  id: UuidSchema.nullable().optional(),
  marketplaceId: z.string().trim().min(1).nullable().optional(),
  activate: z.boolean().optional(),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().nullable().optional(),
  tokens: z.record(z.string(), z.string()),
  background: z.record(z.string(), z.unknown()).nullable().optional(),
  ui: z.record(z.string(), z.unknown()).nullable().optional(),
  editor: z.record(z.string(), z.unknown()).nullable().optional(),
  preview: z.record(z.string(), z.unknown()).nullable().optional(),
});

export const SearchMarketplaceAppearanceThemesInputSchema = z.object({
  query: z.string().trim().min(1).max(120),
  limit: z.number().int().min(1).max(50).default(20),
});

export const InstallMarketplaceAppearanceThemeInputSchema = z.object({
  marketplaceId: z.string().trim().min(1),
  activate: z.boolean(),
});

export const PublishMarketplaceAppearanceThemeInputSchema = AppearanceThemeIdInputSchema;

export const MarketplaceAppearanceThemeResponseSchema = z.object({
  marketplaceId: z.string().min(1),
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  tokens: z.record(z.string(), z.string()),
  background: z.record(z.string(), z.unknown()).nullable().optional(),
  ui: z.record(z.string(), z.unknown()).nullable().optional(),
  editor: z.record(z.string(), z.unknown()).nullable().optional(),
  preview: z.record(z.string(), z.unknown()).nullable().optional(),
});

export const MarketplaceAppearanceThemeListResponseSchema = z.array(MarketplaceAppearanceThemeResponseSchema);

export const DeleteAppearanceThemeResponseSchema = z.object({
  success: z.boolean(),
});

export type AppearanceThemeIdInput = z.infer<typeof AppearanceThemeIdInputSchema>;
export type SaveAppearanceThemeInput = z.infer<typeof SaveAppearanceThemeInputSchema>;
export type SearchMarketplaceAppearanceThemesInput = z.infer<typeof SearchMarketplaceAppearanceThemesInputSchema>;
export type InstallMarketplaceAppearanceThemeInput = z.infer<typeof InstallMarketplaceAppearanceThemeInputSchema>;
export type PublishMarketplaceAppearanceThemeInput = z.infer<typeof PublishMarketplaceAppearanceThemeInputSchema>;
