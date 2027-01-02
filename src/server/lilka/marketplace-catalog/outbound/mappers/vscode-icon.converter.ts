import { Injectable } from '@nestjs/common';

/**
 * Converts VS Code icon theme manifests into Lilka's `definition` + `assets` + `fallback`
 * format consumed by `ResolveAppearanceIconsUseCase` and `SaveAppearanceIconUseCase`.
 */

type VscodeIconDefinition = {
  iconPath?: string;
};

export type VscodeIconThemeJson = {
  iconDefinitions?: Record<string, VscodeIconDefinition>;
  fileExtensions?: Record<string, string>;
  fileNames?: Record<string, string>;
  folderNames?: Record<string, string>;
  folderNamesExpanded?: Record<string, string>;
  languageIds?: Record<string, string>;
  file?: string;
  folder?: string;
  folderExpanded?: string;
};

export type IconAssetResolver = (iconPath: string) => Promise<string | null>;

export type ConvertedLilkaIconTheme = {
  definition: Record<string, unknown>;
  assets: Record<string, string>;
  fallback: Record<string, unknown>;
};

const SAFE_DATA_URI_PATTERN = /^data:image\/(?:svg\+xml|png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i;

@Injectable()
export class VscodeIconConverter {
  async convert(manifest: VscodeIconThemeJson, resolveAsset: IconAssetResolver): Promise<ConvertedLilkaIconTheme> {
    const definitions = manifest.iconDefinitions ?? {};
    const usedIds = new Set<string>();

    const fileIcons: Record<string, string> = {};
    const folderIcons: Record<string, string> = {};
    const fileExtensions: Record<string, string> = {};
    const fileNames: Record<string, string> = {};
    const folderNames: Record<string, string> = {};
    const folderNamesExpanded: Record<string, string> = {};
    const languageIds: Record<string, string> = {};

    for (const [ext, id] of Object.entries(manifest.fileExtensions ?? {})) {
      if (typeof id !== 'string' || !id.trim()) continue;
      const key = this.sanitizeIconName(id);
      const normalizedExt = ext.replace(/^\./, '').toLowerCase();
      if (!normalizedExt) continue;
      fileIcons[`.${normalizedExt}`] = key;
      fileExtensions[normalizedExt] = key;
      usedIds.add(id);
    }

    for (const [fileName, id] of Object.entries(manifest.fileNames ?? {})) {
      if (typeof id !== 'string' || !id.trim()) continue;
      const key = this.sanitizeIconName(id);
      const normalizedName = fileName.toLowerCase();
      fileIcons[normalizedName] = key;
      fileNames[normalizedName] = key;
      usedIds.add(id);
    }

    for (const [folderName, id] of Object.entries(manifest.folderNames ?? {})) {
      if (typeof id !== 'string' || !id.trim()) continue;
      const key = this.sanitizeIconName(id);
      const normalizedFolder = folderName.toLowerCase();
      folderIcons[normalizedFolder] = key;
      folderNames[normalizedFolder] = key;
      usedIds.add(id);
    }

    for (const [folderName, id] of Object.entries(manifest.folderNamesExpanded ?? {})) {
      if (typeof id !== 'string' || !id.trim()) continue;
      const key = this.sanitizeIconName(id);
      folderNamesExpanded[folderName.toLowerCase()] = key;
      usedIds.add(id);
    }

    for (const [languageId, id] of Object.entries(manifest.languageIds ?? {})) {
      if (typeof id !== 'string' || !id.trim()) continue;
      const key = this.sanitizeIconName(id);
      languageIds[languageId.toLowerCase()] = key;
      usedIds.add(id);
    }

    const defaultFile = typeof manifest.file === 'string' ? manifest.file : '';
    const defaultFolder = typeof manifest.folder === 'string' ? manifest.folder : '';
    const defaultFolderOpen = typeof manifest.folderExpanded === 'string' ? manifest.folderExpanded : defaultFolder;

    if (defaultFile) usedIds.add(defaultFile);
    if (defaultFolder) usedIds.add(defaultFolder);
    if (defaultFolderOpen) usedIds.add(defaultFolderOpen);

    const assets: Record<string, string> = {};
    for (const id of usedIds) {
      const def = definitions[id];
      if (!def?.iconPath) continue;
      const dataUri = await resolveAsset(def.iconPath);
      if (dataUri && SAFE_DATA_URI_PATTERN.test(dataUri.trim())) {
        assets[this.sanitizeIconName(id)] = dataUri;
      }
    }

    const fallbackFile = defaultFile ? this.sanitizeIconName(defaultFile) : 'File';
    const fallbackFolder = defaultFolder ? this.sanitizeIconName(defaultFolder) : 'Folder';
    const fallbackFolderOpen = defaultFolderOpen ? this.sanitizeIconName(defaultFolderOpen) : fallbackFolder;

    return {
      definition: {
        fileIcons,
        folderIcons,
        fileExtensions,
        fileNames,
        folderNames,
        folderNamesExpanded,
        languageIds,
        ...(defaultFile ? { file: fallbackFile } : {}),
        ...(defaultFolder ? { folder: fallbackFolder } : {}),
        ...(defaultFolderOpen ? { folderExpanded: fallbackFolderOpen } : {}),
      },
      assets,
      fallback: {
        file: fallbackFile,
        folder: fallbackFolder,
        folderOpen: fallbackFolderOpen,
      },
    };
  }

  private sanitizeIconName(id: string): string {
    return id.replace(/[^a-zA-Z0-9_-]/g, '_');
  }
}
