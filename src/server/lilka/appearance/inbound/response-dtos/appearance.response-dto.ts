import { z } from 'zod';
import {
  AppearanceIconThemeArtifactSchema,
  AppearanceSettingsSchema,
  AppearanceThemeArtifactSchema,
  AppearanceWorkspacePreferencesSchema,
  ColorThemeManifestSchema,
  IconThemeManifestSchema,
  InstalledAppearanceExtensionSchema,
  MarketplaceAppearanceExtensionSchema,
  ProductIconThemeManifestSchema,
  ResolvedColorThemeSchema,
  ResolvedIconSchema,
} from '@/server/shared/schemas/appearance-schemas';

export const AppearanceThemeResponse = AppearanceThemeArtifactSchema.extend({
  id: z.string(),
  sourceListingId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const AppearanceIconThemeResponse = AppearanceIconThemeArtifactSchema.extend({
  id: z.string(),
  sourceListingId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const AppearancePreferencesResponse = AppearanceWorkspacePreferencesSchema.extend({
  id: z.string(),
  activeThemeId: z.string().nullable(),
  activeIconThemeId: z.string().nullable(),
  colorThemeId: z.string(),
  defaultIconThemeId: z.string(),
  codeIconThemeId: z.string().nullable(),
  coworkIconThemeId: z.string().nullable(),
  productIconThemeId: z.string().nullable(),
});

export const ActiveAppearanceResponse = z.object({
  preferences: AppearancePreferencesResponse,
  theme: AppearanceThemeResponse.nullable(),
  iconTheme: AppearanceIconThemeResponse.nullable(),
});

export const ImportMarketplaceArtifactResponse = z.object({
  type: z.enum(['theme', 'iconTheme']),
  id: z.string(),
  warnings: z.array(z.string()),
});

export const ImportLocalAppearanceExtensionResponse = z.object({
  extension: InstalledAppearanceExtensionSchema,
  warnings: z.array(z.string()),
});

export const InstallMarketplaceAppearanceExtensionResponse = z.object({
  extension: InstalledAppearanceExtensionSchema,
  warnings: z.array(z.string()),
});

export class AppearanceResponseDto {
  static Theme = AppearanceThemeResponse;
  static ThemeArtifact = AppearanceThemeArtifactSchema;
  static ThemeList = z.array(AppearanceThemeResponse);
  static IconTheme = AppearanceIconThemeResponse;
  static IconThemeArtifact = AppearanceIconThemeArtifactSchema;
  static IconThemeList = z.array(AppearanceIconThemeResponse);
  static InstalledAppearanceExtension = InstalledAppearanceExtensionSchema;
  static InstalledAppearanceExtensionList = z.array(InstalledAppearanceExtensionSchema);
  static MarketplaceAppearanceExtension = MarketplaceAppearanceExtensionSchema;
  static MarketplaceAppearanceExtensionList = z.array(MarketplaceAppearanceExtensionSchema);
  static IconThemeManifest = IconThemeManifestSchema;
  static IconThemeManifestList = z.array(IconThemeManifestSchema);
  static ColorThemeManifest = ColorThemeManifestSchema;
  static ColorThemeManifestList = z.array(ColorThemeManifestSchema);
  static ProductIconThemeManifestList = z.array(ProductIconThemeManifestSchema);
  static ProductIconThemeManifest = ProductIconThemeManifestSchema.nullable();
  static ResolvedColorTheme = ResolvedColorThemeSchema;
  static AppearanceSettings = AppearanceSettingsSchema;
  static ResolvedIcon = ResolvedIconSchema;
  static ResolvedIconList = z.array(ResolvedIconSchema);
  static Preferences = AppearancePreferencesResponse;
  static ActiveAppearance = ActiveAppearanceResponse;
  static ImportMarketplaceArtifact = ImportMarketplaceArtifactResponse;
  static ImportLocalAppearanceExtension = ImportLocalAppearanceExtensionResponse;
  static InstallMarketplaceAppearanceExtension = InstallMarketplaceAppearanceExtensionResponse;
}
