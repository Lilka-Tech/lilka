import { z } from 'zod';
import {
  AppearanceIconThemeArtifactSchema,
  AppearanceSettingsSchema,
  AppearanceSpaceSchema,
  AppearanceThemeArtifactSchema,
  AppearanceWorkspacePreferencesSchema,
  type IconThemeManifest,
  type InstalledAppearanceExtension,
  InstalledAppearanceExtensionSchema,
  type MarketplaceAppearanceExtension,
  type MarketplaceAppearanceExtensionFilter,
  MarketplaceAppearanceExtensionFilterSchema,
  MarketplaceAppearanceExtensionSchema,
  type MarketplaceAppearanceExtensionSource,
  MarketplaceAppearanceExtensionSourceFilterSchema,
  type ResolvedIcon,
  ResolveIconInputSchema as SharedResolveIconInputSchema,
  ResolveIconsInputSchema as SharedResolveIconsInputSchema,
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
  MarketplaceAppearanceExtensionSourceFilterSchema,
  MarketplaceArtifactSchema,
};
export const ResolveIconInputSchema = SharedResolveIconInputSchema;
export const ResolveIconsInputSchema = SharedResolveIconsInputSchema;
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
  colorThemeId: z.string().min(1).optional(),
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
    query: z.string().trim().min(1).max(120).optional(),
    source: MarketplaceAppearanceExtensionSourceFilterSchema.optional(),
    limit: z.number().int().min(1).max(50).default(24),
  })
  .default({ filter: 'all', limit: 24 });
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
export type ListMarketplaceAppearanceExtensionsInputType = z.input<typeof ListMarketplaceAppearanceExtensionsInput>;
export type InstallMarketplaceAppearanceExtensionInputType = z.infer<typeof InstallMarketplaceAppearanceExtensionInput>;
export type ImportLocalAppearanceExtensionInputType = z.infer<typeof ImportLocalAppearanceExtensionInput>;
export type InstallAppearanceExtensionPackageInput = ImportLocalAppearanceExtensionInputType & { source?: 'local' | 'remote' };
export type InstallAppearanceExtensionPackageResult = {
  extension: InstalledAppearanceExtension;
  warnings: string[];
};
export type ImportMarketplaceArtifactResult = {
  type: 'theme' | 'iconTheme';
  id: string;
  warnings: string[];
};
export type ImportLocalAppearanceExtensionResult = {
  extension: InstalledAppearanceExtension;
  warnings: string[];
};
export type ListAppearanceMarketplaceExtensionsQuery = {
  filter?: MarketplaceAppearanceExtensionFilter;
  query?: string;
  source?: MarketplaceAppearanceExtensionSource;
  limit?: number;
};
export type AppearanceMarketplaceInstallCandidate = {
  extension: MarketplaceAppearanceExtension;
  installedExtension?: InstalledAppearanceExtension;
  warnings?: string[];
};
export type AppearanceIconAssetHydrationInput = {
  icon: ResolvedIcon;
  theme: IconThemeManifest;
  installedExtensions: InstalledAppearanceExtension[];
};
export type AppearanceActiveResult = {
  preferences: import('../entities/appearance-preference.entity').AppearancePreferenceEntity;
  theme: import('../entities/appearance-theme.entity').AppearanceThemeEntity | null;
  iconTheme: import('../entities/appearance-icon-theme.entity').AppearanceIconThemeEntity | null;
};
