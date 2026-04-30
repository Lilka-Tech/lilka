import { z } from 'zod';
import {
  AppearanceIconThemeArtifactSchema,
  AppearanceThemeArtifactSchema,
  AppearanceWorkspacePreferencesSchema,
} from '@/server/shared/schemas/appearance-schemas';
import { MarketplaceArtifactSchema } from '@/server/shared/schemas/marketplace-artifact-schemas';

export { AppearanceIconThemeArtifactSchema, AppearanceThemeArtifactSchema, AppearanceWorkspacePreferencesSchema, MarketplaceArtifactSchema };
export type AppearanceThemeInput = z.infer<typeof AppearanceThemeArtifactSchema>;
export type AppearanceIconThemeInput = z.infer<typeof AppearanceIconThemeArtifactSchema>;
export type AppearanceWorkspacePreferencesInput = z.infer<typeof AppearanceWorkspacePreferencesSchema>;
export type MarketplaceArtifactInput = z.infer<typeof MarketplaceArtifactSchema>;

export const AppearanceIdInput = z.object({ id: z.string() });
export const CreateThemeInput = AppearanceThemeArtifactSchema.extend({
  sourceListingId: z.string().nullable().optional(),
  apply: z.boolean().optional(),
});
export const UpdateThemeInput = z.object({
  id: z.string(),
  manifestVersion: z.literal('1.0').optional(),
  type: z.literal('theme').optional(),
  name: z.string().min(1).max(120).optional(),
  description: z.string().min(1).optional(),
  semver: z
    .string()
    .regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, 'Must follow semver')
    .optional(),
  modeHint: AppearanceThemeArtifactSchema.shape.modeHint.optional(),
  tokens: AppearanceThemeArtifactSchema.shape.tokens.optional(),
  preview: AppearanceThemeArtifactSchema.shape.preview,
  sourceListingId: z.string().nullable().optional(),
  apply: z.boolean().optional(),
});
export const CreateIconThemeInput = AppearanceIconThemeArtifactSchema.extend({
  sourceListingId: z.string().nullable().optional(),
  apply: z.boolean().optional(),
});
export const UpdateIconThemeInput = z.object({
  id: z.string(),
  manifestVersion: z.literal('1.0').optional(),
  type: z.literal('iconTheme').optional(),
  name: z.string().min(1).max(120).optional(),
  description: z.string().min(1).optional(),
  semver: z
    .string()
    .regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, 'Must follow semver')
    .optional(),
  fileIcons: AppearanceIconThemeArtifactSchema.shape.fileIcons.optional(),
  folderIcons: AppearanceIconThemeArtifactSchema.shape.folderIcons.optional(),
  fallback: AppearanceIconThemeArtifactSchema.shape.fallback.optional(),
  sourceListingId: z.string().nullable().optional(),
  apply: z.boolean().optional(),
});
export const UpdateWorkspacePreferencesInput = AppearanceWorkspacePreferencesSchema.partial();
export const ImportMarketplaceArtifactInput = MarketplaceArtifactSchema;
