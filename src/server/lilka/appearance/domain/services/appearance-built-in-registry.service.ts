import { Injectable } from '@nestjs/common';
import {
  BUILTIN_APPEARANCE_EXTENSION_ID,
  BUILTIN_COLOR_THEME_ID,
  BUILTIN_ICON_THEME_ID,
  type ColorThemeManifest,
  type IconThemeManifest,
  type InstalledAppearanceExtension,
} from '@/server/shared/schemas/appearance-schemas';

@Injectable()
export class AppearanceBuiltInRegistryService {
  private readonly builtInColorTheme: ColorThemeManifest = {
    id: BUILTIN_COLOR_THEME_ID,
    label: 'Lilka Default',
    sourceExtensionId: BUILTIN_APPEARANCE_EXTENSION_ID,
    uiTheme: 'vs-dark',
  };

  private readonly builtInIconTheme: IconThemeManifest = {
    id: BUILTIN_ICON_THEME_ID,
    label: 'Lilka Default Icons',
    sourceExtensionId: BUILTIN_APPEARANCE_EXTENSION_ID,
    definition: {
      iconDefinitions: {
        file: { iconPath: 'builtin/file.svg' },
        folder: { iconPath: 'builtin/folder.svg' },
        folderOpen: { iconPath: 'builtin/folder-open.svg' },
      },
      file: 'file',
      folder: 'folder',
      folderExpanded: 'folderOpen',
      fileExtensions: {},
      fileNames: {},
      folderNames: {},
      folderNamesExpanded: {},
      languageIds: {},
      fonts: [],
    },
    capabilities: {
      fileIcons: true,
      folderIcons: true,
      svg: false,
      font: false,
    },
  };

  private readonly builtInExtension: InstalledAppearanceExtension = {
    id: BUILTIN_APPEARANCE_EXTENSION_ID,
    publisher: 'lilka',
    name: 'builtin-appearance',
    version: '1.0.0',
    displayName: 'Lilka Built-in Appearance',
    source: 'builtin',
    iconThemes: [this.builtInIconTheme],
    colorThemes: [this.builtInColorTheme],
    productIconThemes: [],
    enabled: true,
  };

  listInstalledExtensions(): InstalledAppearanceExtension[] {
    return [this.builtInExtension];
  }

  listIconThemes(): IconThemeManifest[] {
    return [this.builtInIconTheme];
  }

  listColorThemes(): ColorThemeManifest[] {
    return [this.builtInColorTheme];
  }
}
