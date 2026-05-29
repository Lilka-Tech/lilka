import { Injectable } from '@nestjs/common';

/**
 * Converts VS Code icon theme manifest to Lilka icon format.
 *
 * VS Code icon themes have:
 *   - iconDefinitions: { [id]: { iconPath: "relative/path.svg" } }
 *   - fileExtensions: { "ts": "id" }
 *   - fileNames: { "package.json": "id" }
 *   - folderNames: { "src": "id" }
 *   - file: "default-file-id"
 *   - folder: "default-folder-id"
 *   - folderExpanded: "default-folder-open-id"
 *
 * Lilka uses:
 *   - definition: { fileIcons: { ".ts": "iconName" }, folderIcons: { "src": "iconName" } }
 *   - assets: { "iconName": "data:image/svg+xml;base64,..." }
 *   - fallback: { file: "iconName", folder: "iconName", folderOpen: "iconName" }
 */

type VscodeIconDefinition = { iconPath: string };

export type VscodeIconThemeJson = {
  iconDefinitions?: Record<string, VscodeIconDefinition>;
  fileExtensions?: Record<string, string>;
  fileNames?: Record<string, string>;
  folderNames?: Record<string, string>;
  folderNamesExpanded?: Record<string, string>;
  file?: string;
  folder?: string;
  folderExpanded?: string;
};

export type IconAssetResolver = (iconPath: string) => Promise<string | null>;

@Injectable()
export class VscodeIconConverter {
  async convert(
    manifest: VscodeIconThemeJson,
    resolveAsset: IconAssetResolver,
  ): Promise<{
    definition: Record<string, unknown>;
    assets: Record<string, string>;
    fallback: Record<string, unknown>;
  }> {
    const definitions = manifest.iconDefinitions ?? {};
    const usedIds = new Set<string>();

    // Collect all referenced icon IDs
    const fileIcons: Record<string, string> = {};
    const folderIcons: Record<string, string> = {};

    for (const [ext, id] of Object.entries(manifest.fileExtensions ?? {})) {
      const name = this.sanitizeIconName(id);
      fileIcons[`.${ext}`] = name;
      usedIds.add(id);
    }

    for (const [fileName, id] of Object.entries(manifest.fileNames ?? {})) {
      const name = this.sanitizeIconName(id);
      fileIcons[fileName.toLowerCase()] = name;
      usedIds.add(id);
    }

    for (const [folderName, id] of Object.entries(manifest.folderNames ?? {})) {
      const name = this.sanitizeIconName(id);
      folderIcons[folderName.toLowerCase()] = name;
      usedIds.add(id);
    }

    // Defaults
    const defaultFile = manifest.file ?? '';
    const defaultFolder = manifest.folder ?? '';
    const defaultFolderOpen = manifest.folderExpanded ?? defaultFolder;
    if (defaultFile) usedIds.add(defaultFile);
    if (defaultFolder) usedIds.add(defaultFolder);
    if (defaultFolderOpen) usedIds.add(defaultFolderOpen);

    // Resolve assets (SVG → base64 data URI)
    const assets: Record<string, string> = {};
    for (const id of usedIds) {
      const def = definitions[id];
      if (!def?.iconPath) continue;
      const dataUri = await resolveAsset(def.iconPath);
      if (dataUri) assets[this.sanitizeIconName(id)] = dataUri;
    }

    return {
      definition: { fileIcons, folderIcons },
      assets,
      fallback: {
        file: this.sanitizeIconName(defaultFile) || 'File',
        folder: this.sanitizeIconName(defaultFolder) || 'Folder',
        folderOpen: this.sanitizeIconName(defaultFolderOpen) || 'Folder',
      },
    };
  }

  private sanitizeIconName(id: string): string {
    return id.replace(/[^a-zA-Z0-9_-]/g, '_');
  }
}
