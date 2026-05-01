import {
  type AppearanceSettings,
  BUILTIN_COLOR_THEME_ID,
  BUILTIN_ICON_THEME_ID,
  type ColorThemeManifest,
  type IconThemeManifest,
  type InstalledAppearanceExtension,
} from '@/server/shared/schemas/appearance-schemas';
import type { AppearanceExtensionEntity } from '../entities/appearance-extension.entity';
import type { AppearanceIconThemeEntity } from '../entities/appearance-icon-theme.entity';
import type { AppearancePreferenceEntity } from '../entities/appearance-preference.entity';
import type { AppearanceThemeEntity } from '../entities/appearance-theme.entity';

export class AppearanceManifestService {
  static preferencesToSettings(preferences: AppearancePreferenceEntity): AppearanceSettings {
    const defaultIconThemeId = preferences.defaultIconThemeId ?? preferences.activeIconThemeId ?? BUILTIN_ICON_THEME_ID;
    return {
      colorThemeId: preferences.colorThemeId ?? preferences.activeThemeId ?? BUILTIN_COLOR_THEME_ID,
      iconThemeBySpace: {
        default: defaultIconThemeId,
        code: preferences.codeIconThemeId ?? undefined,
        cowork: preferences.coworkIconThemeId ?? undefined,
      },
      productIconThemeId: preferences.productIconThemeId ?? undefined,
    };
  }

  static extensionToManifest(extension: AppearanceExtensionEntity): InstalledAppearanceExtension {
    return {
      id: extension.id,
      publisher: extension.publisher ?? undefined,
      name: extension.name,
      version: extension.version ?? undefined,
      displayName: extension.displayName ?? undefined,
      source: extension.source,
      iconThemes: extension.iconThemes,
      colorThemes: extension.colorThemes,
      productIconThemes: extension.productIconThemes ?? undefined,
      installedPath: extension.installedPath ?? undefined,
      enabled: extension.enabled,
    };
  }

  static iconThemeEntityToManifest(theme: AppearanceIconThemeEntity): IconThemeManifest {
    return {
      id: theme.id,
      label: theme.name,
      sourceExtensionId: theme.sourceListingId ? `lilka-marketplace:${theme.sourceListingId}` : `lilka-local:${theme.id}`,
      definition: theme.definition ?? undefined,
      capabilities: {
        fileIcons: true,
        folderIcons: true,
        svg: false,
        font: false,
      },
    };
  }

  static themeEntityToManifest(theme: AppearanceThemeEntity): ColorThemeManifest {
    return {
      id: theme.id,
      label: theme.name,
      sourceExtensionId: theme.sourceListingId ? `lilka-marketplace:${theme.sourceListingId}` : `lilka-local:${theme.id}`,
      uiTheme: theme.modeHint === 'dark' ? 'vs-dark' : 'vs-light',
      tokens: theme.tokens,
      preview: theme.preview ?? undefined,
    };
  }

  static dedupeById<T extends { id: string }>(items: T[]): T[] {
    const seen = new Set<string>();
    return items.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }
}
