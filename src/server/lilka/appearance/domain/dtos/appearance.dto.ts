import { z } from 'zod';
import {
  AppearanceIconThemeArtifactSchema,
  AppearanceSettingsSchema,
  AppearanceSpaceSchema,
  AppearanceThemeArtifactSchema,
  AppearanceWorkspacePreferencesSchema,
  InstalledAppearanceExtensionSchema,
  MarketplaceAppearanceExtensionFilterSchema,
  MarketplaceAppearanceExtensionSchema,
  ResolveIconInputSchema as SharedResolveIconInputSchema,
} from '@/server/shared/schemas/appearance-schemas';
import { MarketplaceArtifactSchema } from '@/server/shared/schemas/marketplace-artifact-schemas';

export {
  AppearanceIconThemeArtifactSchema,
  AppearanceSettingsSchema,
  AppearanceSpaceSchema,
  AppearanceThemeArtifactSchema,
  AppearanceWorkspacePreferencesSchema,
  InstalledAppearanceExtensionSchema,
  MarketplaceAppearanceExtensionFilterSchema,
  MarketplaceAppearanceExtensionSchema,
  MarketplaceArtifactSchema,
};
export const ResolveIconInputSchema = SharedResolveIconInputSchema;
export type AppearanceThemeInput = z.infer<typeof AppearanceThemeArtifactSchema>;
export type AppearanceIconThemeInput = z.infer<typeof AppearanceIconThemeArtifactSchema>;
export type AppearanceWorkspacePreferencesInput = z.infer<typeof AppearanceWorkspacePreferencesSchema>;
export type AppearanceSettingsInput = z.infer<typeof AppearanceSettingsSchema>;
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
  definition: AppearanceIconThemeArtifactSchema.shape.definition.optional(),
  fallback: AppearanceIconThemeArtifactSchema.shape.fallback.optional(),
  sourceListingId: z.string().nullable().optional(),
  apply: z.boolean().optional(),
});
export const UpdateWorkspacePreferencesInput = AppearanceWorkspacePreferencesSchema.partial();
export const UpdateAppearanceSettingsInput = z.object({
  colorThemeId: AppearanceSettingsSchema.shape.colorThemeId.optional(),
  iconThemeBySpace: z
    .object({
      default: z.string().min(1).optional(),
      code: z.string().min(1).optional().nullable(),
      cowork: z.string().min(1).optional().nullable(),
    })
    .optional(),
  productIconThemeId: z.string().min(1).optional().nullable(),
});
export const AppearanceSpaceInput = z.object({ space: AppearanceSpaceSchema });
export const ListMarketplaceAppearanceExtensionsInput = z
  .object({
    filter: MarketplaceAppearanceExtensionFilterSchema.default('all'),
  })
  .default({ filter: 'all' });
export const UpsertInstalledAppearanceExtensionInput = InstalledAppearanceExtensionSchema;
export const InstallMarketplaceAppearanceExtensionInput = z.object({
  id: z.string().min(1),
});
export const MarketplaceAppearanceExtensionListOutput = z.array(MarketplaceAppearanceExtensionSchema);
export const ImportMarketplaceArtifactInput = MarketplaceArtifactSchema;
export const ImportLocalAppearanceExtensionInput = z.object({
  sourcePath: z.string().min(1),
});
export type UpdateAppearanceSettingsInputType = z.infer<typeof UpdateAppearanceSettingsInput>;
export type ListMarketplaceAppearanceExtensionsInputType = z.infer<typeof ListMarketplaceAppearanceExtensionsInput>;
export type InstallMarketplaceAppearanceExtensionInputType = z.infer<typeof InstallMarketplaceAppearanceExtensionInput>;
export type ImportLocalAppearanceExtensionInputType = z.infer<typeof ImportLocalAppearanceExtensionInput>;
