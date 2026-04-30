import { z } from 'zod';
import {
  AppearanceIconThemeArtifactSchema,
  AppearanceThemeArtifactSchema,
  AppearanceWorkspacePreferencesSchema,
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

export class AppearanceResponseDto {
  static Theme = AppearanceThemeResponse;
  static ThemeArtifact = AppearanceThemeArtifactSchema;
  static ThemeList = z.array(AppearanceThemeResponse);
  static IconTheme = AppearanceIconThemeResponse;
  static IconThemeArtifact = AppearanceIconThemeArtifactSchema;
  static IconThemeList = z.array(AppearanceIconThemeResponse);
  static Preferences = AppearancePreferencesResponse;
  static ActiveAppearance = ActiveAppearanceResponse;
  static ImportMarketplaceArtifact = ImportMarketplaceArtifactResponse;
}
