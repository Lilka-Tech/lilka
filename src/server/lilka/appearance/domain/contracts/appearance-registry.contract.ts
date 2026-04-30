import type { ColorThemeManifest, IconThemeManifest, InstalledAppearanceExtension, ProductIconThemeManifest } from '@/server/shared/schemas/appearance-schemas';

export abstract class AppearanceRegistryContract {
  abstract listInstalledAppearanceExtensions(): Promise<InstalledAppearanceExtension[]>;
  abstract listAvailableIconThemes(): Promise<IconThemeManifest[]>;
  abstract listAvailableColorThemes(): Promise<ColorThemeManifest[]>;
  abstract listAvailableProductIconThemes(): Promise<ProductIconThemeManifest[]>;
  abstract upsertInstalledAppearanceExtension(extension: InstalledAppearanceExtension): Promise<InstalledAppearanceExtension>;
}
