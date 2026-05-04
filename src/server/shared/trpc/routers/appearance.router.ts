import { t, publicProcedure } from "../trpc-instance";
import { AppearanceResponseDto } from "@/server/lilka/appearance/inbound/response-dtos/appearance.response-dto";
import { ListMarketplaceAppearanceExtensionsInput, CreateThemeInput, UpdateThemeInput, AppearanceIdInput, CreateIconThemeInput, UpdateIconThemeInput, UpdateWorkspacePreferencesInput, UpdateAppearanceSettingsInput, AppearanceSpaceInput, ImportMarketplaceArtifactInput, ImportLocalAppearanceExtensionInput, InstallMarketplaceAppearanceExtensionInput } from "@/server/lilka/appearance/domain/dtos/appearance.dto";
import { ResolveIconInputSchema, ResolveIconsInputSchema } from "@/server/shared/schemas/appearance-schemas";
import { z } from "zod";

export const appearanceRouter = t.router({
  listThemes: publicProcedure
    .output(AppearanceResponseDto.ThemeList)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  listIconThemes: publicProcedure
    .output(AppearanceResponseDto.IconThemeList)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  listInstalledAppearanceExtensions: publicProcedure
    .output(AppearanceResponseDto.InstalledAppearanceExtensionList)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  listMarketplaceAppearanceExtensions: publicProcedure
    .input(ListMarketplaceAppearanceExtensionsInput)
    .output(AppearanceResponseDto.MarketplaceAppearanceExtensionList)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  listAvailableIconThemes: publicProcedure
    .output(AppearanceResponseDto.IconThemeManifestList)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  listAvailableColorThemes: publicProcedure
    .output(AppearanceResponseDto.ColorThemeManifestList)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  listAvailableProductIconThemes: publicProcedure
    .output(AppearanceResponseDto.ProductIconThemeManifestList)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  getActiveAppearance: publicProcedure
    .output(AppearanceResponseDto.ActiveAppearance)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createTheme: publicProcedure
    .input(CreateThemeInput)
    .output(AppearanceResponseDto.Theme)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateTheme: publicProcedure
    .input(UpdateThemeInput)
    .output(AppearanceResponseDto.Theme)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteTheme: publicProcedure
    .input(AppearanceIdInput)
    .output(z.object({ success: z.boolean() }))
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createIconTheme: publicProcedure
    .input(CreateIconThemeInput)
    .output(AppearanceResponseDto.IconTheme)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateIconTheme: publicProcedure
    .input(UpdateIconThemeInput)
    .output(AppearanceResponseDto.IconTheme)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteIconTheme: publicProcedure
    .input(AppearanceIdInput)
    .output(z.object({ success: z.boolean() }))
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  applyTheme: publicProcedure
    .input(AppearanceIdInput)
    .output(AppearanceResponseDto.Preferences)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  resetTheme: publicProcedure
    .output(AppearanceResponseDto.Preferences)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  applyIconTheme: publicProcedure
    .input(AppearanceIdInput)
    .output(AppearanceResponseDto.Preferences)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  resetIconTheme: publicProcedure
    .output(AppearanceResponseDto.Preferences)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  getWorkspacePreferences: publicProcedure
    .output(AppearanceResponseDto.Preferences)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateWorkspacePreferences: publicProcedure
    .input(UpdateWorkspacePreferencesInput)
    .output(AppearanceResponseDto.Preferences)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  getAppearanceSettings: publicProcedure
    .output(AppearanceResponseDto.AppearanceSettings)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateAppearanceSettings: publicProcedure
    .input(UpdateAppearanceSettingsInput)
    .output(AppearanceResponseDto.AppearanceSettings)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  resetAppearanceSettings: publicProcedure
    .output(AppearanceResponseDto.AppearanceSettings)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  getEffectiveIconThemeForSpace: publicProcedure
    .input(AppearanceSpaceInput)
    .output(AppearanceResponseDto.IconThemeManifest)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  getEffectiveColorTheme: publicProcedure
    .output(AppearanceResponseDto.ResolvedColorTheme)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  getEffectiveProductIconTheme: publicProcedure
    .output(AppearanceResponseDto.ProductIconThemeManifest)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  resolveIcon: publicProcedure
    .input(ResolveIconInputSchema)
    .output(AppearanceResponseDto.ResolvedIcon)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  resolveIcons: publicProcedure
    .input(ResolveIconsInputSchema)
    .output(AppearanceResponseDto.ResolvedIconList)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  exportTheme: publicProcedure
    .input(AppearanceIdInput)
    .output(AppearanceResponseDto.ThemeArtifact)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  exportIconTheme: publicProcedure
    .input(AppearanceIdInput)
    .output(AppearanceResponseDto.IconThemeArtifact)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  importMarketplaceArtifact: publicProcedure
    .input(ImportMarketplaceArtifactInput)
    .output(AppearanceResponseDto.ImportMarketplaceArtifact)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  importLocalAppearanceExtension: publicProcedure
    .input(ImportLocalAppearanceExtensionInput)
    .output(AppearanceResponseDto.ImportLocalAppearanceExtension)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  installMarketplaceAppearanceExtension: publicProcedure
    .input(InstallMarketplaceAppearanceExtensionInput)
    .output(AppearanceResponseDto.InstallMarketplaceAppearanceExtension)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
