import type { AppearanceSettings, AppearanceSpace, IconThemeManifest, ResolvedColorTheme } from '@/server/shared/schemas/appearance-schemas';

export abstract class AppearanceResolverContract {
  abstract getAppearanceSettings(): Promise<AppearanceSettings>;
  abstract updateAppearanceSettings(settings: Partial<AppearanceSettings>): Promise<AppearanceSettings>;
  abstract resetAppearanceSettings(): Promise<AppearanceSettings>;
  abstract getEffectiveIconThemeForSpace(space: AppearanceSpace): Promise<IconThemeManifest>;
  abstract getEffectiveColorTheme(): Promise<ResolvedColorTheme>;
}
