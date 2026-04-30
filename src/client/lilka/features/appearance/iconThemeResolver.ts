import { type AppearanceFileIconName, type AppearanceIconThemeArtifact, BUILTIN_ICON_THEME_ID } from '@/server/shared/schemas/appearance-schemas';

export type AppearanceIconTheme = AppearanceIconThemeArtifact & {
  id: string;
};

export interface AppearanceIconTarget {
  name: string;
  isDirectory: boolean;
  isExpanded?: boolean;
}

export const DEFAULT_APPEARANCE_ICON_THEME: AppearanceIconTheme = {
  id: BUILTIN_ICON_THEME_ID,
  manifestVersion: '1.0',
  type: 'iconTheme',
  name: 'Lilka Default Icons',
  description: 'Built-in Lilka file icons',
  semver: '1.0.0',
  fileIcons: {},
  folderIcons: {},
  fallback: {
    file: 'File',
    folder: 'Folder',
    folderOpen: 'Folder',
  },
};

export function resolveAppearanceFileIcon(theme: AppearanceIconTheme | null | undefined, target: AppearanceIconTarget): AppearanceFileIconName {
  const iconTheme = theme ?? DEFAULT_APPEARANCE_ICON_THEME;
  if (target.isDirectory) {
    return iconTheme.folderIcons[target.name] ?? (target.isExpanded ? iconTheme.fallback.folderOpen : iconTheme.fallback.folder);
  }

  const normalized = target.name.toLowerCase();
  const extension = normalized.includes('.') ? `.${normalized.split('.').pop()}` : normalized;
  return iconTheme.fileIcons[normalized] ?? iconTheme.fileIcons[extension] ?? iconTheme.fallback.file;
}
