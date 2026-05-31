import { useCallback, useMemo } from 'react';
import { trpc } from '@/client/lilka/service';
import type { AppearanceFileIconName, AppearanceSpace } from '@/server/shared/schemas/appearance-schemas';
import { type AppearanceIconTarget, type AppearanceIconTheme, DEFAULT_APPEARANCE_ICON_THEME, resolveAppearanceFileIcon } from '../iconThemeResolver';

export interface AppearanceIconResolver {
  themeId: string;
  isLoading: boolean;
  iconFor: (target: AppearanceIconTarget) => AppearanceFileIconName;
}

export function useAppearanceIconResolver(_space: AppearanceSpace): AppearanceIconResolver {
  const effectiveThemeQuery = trpc.appearanceIconRouter.queryActiveAppearanceIcon.useQuery(undefined, { staleTime: 30_000 });

  const iconTheme = useMemo<AppearanceIconTheme>(() => {
    return createAppearanceIconThemeFromEntity(effectiveThemeQuery.data);
  }, [effectiveThemeQuery.data]);

  const iconFor = useCallback((target: AppearanceIconTarget) => resolveAppearanceFileIcon(iconTheme, target), [iconTheme]);

  return {
    themeId: iconTheme.id,
    isLoading: effectiveThemeQuery.isLoading,
    iconFor,
  };
}

export function createAppearanceIconThemeFromEntity(theme: unknown): AppearanceIconTheme {
  const value = isRecord(theme) ? theme : undefined;
  if (!value) return DEFAULT_APPEARANCE_ICON_THEME;
  const definition = isRecord(value.definition) ? value.definition : {};
  const fallback = isRecord(value.fallback) ? value.fallback : {};
  return {
    id: readString(value.id, DEFAULT_APPEARANCE_ICON_THEME.id),
    manifestVersion: '1.0',
    type: 'iconTheme',
    name: readString(value.name, DEFAULT_APPEARANCE_ICON_THEME.name),
    description: readString(value.description, DEFAULT_APPEARANCE_ICON_THEME.description),
    semver: '1.0.0',
    fileIcons: {
      ...createIconLookup(definition.fileExtensions, { prefixKeysWithDot: true }),
      ...createIconLookup(definition.fileNames),
    },
    folderIcons: createIconLookup(definition.folderNames),
    definition: definition as AppearanceIconTheme['definition'],
    fallback: {
      file: readIconName(fallback.file, DEFAULT_APPEARANCE_ICON_THEME.fallback.file),
      folder: readIconName(fallback.folder, DEFAULT_APPEARANCE_ICON_THEME.fallback.folder),
      folderOpen: readIconName(fallback.folderOpen, DEFAULT_APPEARANCE_ICON_THEME.fallback.folderOpen),
    },
  };
}

function createIconLookup(value: unknown, options?: { prefixKeysWithDot?: boolean }): Record<string, AppearanceFileIconName> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value)
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
      .map(([key, icon]) => [options?.prefixKeysWithDot && key && !key.startsWith('.') ? `.${key}` : key, icon as AppearanceFileIconName]),
  );
}

function readIconName(value: unknown, fallback: AppearanceFileIconName): AppearanceFileIconName {
  return typeof value === 'string' && value.trim() ? (value as AppearanceFileIconName) : fallback;
}

function readString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
