import { useMemo, useRef, useState } from 'react';
import { z } from 'zod';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { getActiveIconThemeId, mapIconThemeManifests, mapLocalAppearanceIconThemes } from './appearanceView.mappers';

const IconRenameContentSchema = z.object({
  marketplaceId: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  definition: z.record(z.string(), z.unknown()),
  assets: z.record(z.string(), z.string()),
  fallback: z.record(z.string(), z.unknown()).nullable().optional(),
});

export function buildAppearanceIconsModel(data: unknown, activeIconThemeIdOverride?: string | null) {
  const localIconThemes = mapLocalAppearanceIconThemes(data);
  const activeIconThemeId = activeIconThemeIdOverride ?? getActiveIconThemeId(localIconThemes);
  return {
    activeIconThemeId,
    availableIconThemes: mapIconThemeManifests(localIconThemes),
    localIconThemes,
  };
}

export function useAppearanceIcons() {
  const utils = trpc.useUtils();
  const iconThemesQuery = trpc.appearanceIconRouter.queryAppearanceIcons.useQuery();
  const activeIconThemeQuery = trpc.appearanceIconRouter.queryActiveAppearanceIcon.useQuery(undefined, {
    placeholderData: (previous) => previous,
  });
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingIconThemeId, setPendingIconThemeId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const renameInFlight = useRef(false);
  const saveIconTheme = trpc.appearanceIconRouter.saveAppearanceIcon.useMutation();

  const syncActiveIconThemeCache = (theme: { id: string; isActive?: boolean }) => {
    utils.appearanceIconRouter.queryActiveAppearanceIcon.setData(undefined, theme as never);
    utils.appearanceIconRouter.queryAppearanceIcons.setData(undefined, (current) => {
      if (!Array.isArray(current)) return current;
      return current.map((entry) => {
        const id = typeof entry?.id === 'string' ? entry.id : '';
        return { ...entry, isActive: id === theme.id };
      });
    });
  };

  const activateIconTheme = trpc.appearanceIconRouter.activateAppearanceIcon.useMutation({
    onSuccess: (theme) => {
      syncActiveIconThemeCache(theme as unknown as { id: string; name: string; isActive?: boolean });
      setPendingIconThemeId(null);
      setMessage(uiText('console.icon.theme.selected.211da8', { value0: (theme as unknown as { name: string }).name }));
    },
    onError: () => {
      setPendingIconThemeId(null);
    },
  });
  const deleteIconTheme = trpc.appearanceIconRouter.deleteAppearanceIcon.useMutation({
    onSuccess: () => {
      void utils.appearanceIconRouter.queryAppearanceIcons.invalidate();
      void utils.appearanceIconRouter.queryActiveAppearanceIcon.invalidate();
      void utils.appearanceIconRouter.resolveAppearanceIcons.invalidate();
      setMessage(uiText('console.icon.theme.deleted.8563ce'));
    },
  });

  const activeIconThemeIdFromQuery = typeof activeIconThemeQuery.data?.id === 'string' ? activeIconThemeQuery.data.id : undefined;
  const {
    activeIconThemeId: activeIconThemeIdFromList,
    availableIconThemes,
    localIconThemes,
  } = useMemo(() => buildAppearanceIconsModel(iconThemesQuery.data, activeIconThemeIdFromQuery), [iconThemesQuery.data, activeIconThemeIdFromQuery]);
  const activeIconThemeId = pendingIconThemeId ?? activeIconThemeIdFromQuery ?? activeIconThemeIdFromList;
  const busy = activateIconTheme.isPending || deleteIconTheme.isPending || renaming;

  const selectIconTheme = async (id: string) => {
    if (!id || activateIconTheme.isPending) return;
    setErrorMessage(null);
    setMessage(null);
    setPendingIconThemeId(id);
    try {
      await activateIconTheme.mutateAsync({ id });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : uiText('console.could.not.select.the.icon.theme.25a328'));
    }
  };

  const removeIconTheme = async (id: string) => {
    setErrorMessage(null);
    setMessage(null);
    try {
      await deleteIconTheme.mutateAsync({ id });
      return true;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : uiText('console.could.not.delete.the.icon.theme.3e6f76'));
      return false;
    }
  };

  const renameIconTheme = async (id: string, name: string) => {
    if (renameInFlight.current) return false;
    renameInFlight.current = true;
    setRenaming(true);
    setErrorMessage(null);
    setMessage(null);
    try {
      const current = (await utils.appearanceIconRouter.queryAppearanceIcons.fetch()).find((theme) => theme.id === id);
      if (!current) throw new Error(uiText('console.icon.pack.not.found.e892bf'));
      await saveIconTheme.mutateAsync({
        ...IconRenameContentSchema.parse(current),
        id: current.id,
        name: name.trim(),
        activate: false,
      });
      await Promise.all([
        utils.appearanceIconRouter.queryAppearanceIcons.invalidate(),
        utils.appearanceIconRouter.queryActiveAppearanceIcon.invalidate(),
        utils.appearanceIconRouter.resolveAppearanceIcons.invalidate(),
      ]);
      setMessage(uiText('console.icon.pack.renamed.a849c7'));
      return true;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : uiText('console.could.not.rename.the.icon.pack.1bfc99'));
      return false;
    } finally {
      renameInFlight.current = false;
      setRenaming(false);
    }
  };

  return {
    clearError: () => setErrorMessage(null),
    activeIconThemeId,
    availableIconThemes,
    busy,
    errorMessage,
    isLoading: iconThemesQuery.isLoading,
    localIconThemes,
    message,
    removeIconTheme,
    renameIconTheme,
    selectIconTheme,
  };
}
