import { useCallback, useMemo } from 'react';
import { trpc } from '@/client/lilka/service';
import type { AppearanceFileIconName, AppearanceSpace } from '@/server/shared/schemas/appearance-schemas';
import { type AppearanceIconTarget, type AppearanceIconTheme, DEFAULT_APPEARANCE_ICON_THEME, resolveAppearanceFileIcon } from '../iconThemeResolver';

export interface AppearanceIconResolver {
  themeId: string;
  isLoading: boolean;
  iconFor: (target: AppearanceIconTarget) => AppearanceFileIconName;
}

export function useAppearanceIconResolver(space: AppearanceSpace): AppearanceIconResolver {
  const effectiveThemeQuery = trpc.appearanceRouter.getEffectiveIconThemeForSpace.useQuery({ space }, { staleTime: 30_000 });
  const localThemesQuery = trpc.appearanceRouter.listIconThemes.useQuery(undefined, { staleTime: 30_000 });

  const iconTheme = useMemo<AppearanceIconTheme>(() => {
    const effectiveThemeId = effectiveThemeQuery.data?.id ?? DEFAULT_APPEARANCE_ICON_THEME.id;
    return (localThemesQuery.data ?? []).find((theme) => theme.id === effectiveThemeId) ?? DEFAULT_APPEARANCE_ICON_THEME;
  }, [effectiveThemeQuery.data?.id, localThemesQuery.data]);

  const iconFor = useCallback((target: AppearanceIconTarget) => resolveAppearanceFileIcon(iconTheme, target), [iconTheme]);

  return {
    themeId: iconTheme.id,
    isLoading: effectiveThemeQuery.isLoading || localThemesQuery.isLoading,
    iconFor,
  };
}
