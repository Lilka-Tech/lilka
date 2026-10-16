import { useMemo, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import {
  getActiveThemeId,
  type LocalAppearanceTheme,
  mapLocalAppearanceThemes,
  mapThemeManifests,
  type ThemeDraft,
  themeDraftToArtifact,
  validateThemeArtifact,
} from './appearanceView.mappers';

export function buildAppearanceThemesModel(data: unknown, activeThemeIdOverride?: string | null) {
  const localThemes = mapLocalAppearanceThemes(data);
  const activeThemeId = activeThemeIdOverride ?? getActiveThemeId(localThemes);
  return {
    activeThemeId,
    availableThemes: mapThemeManifests(localThemes),
    localThemes,
  };
}

export function useAppearanceThemes() {
  const utils = trpc.useUtils();
  const themesQuery = trpc.appearanceThemeRouter.queryAppearanceThemes.useQuery();
  const activeThemeQuery = trpc.appearanceThemeRouter.queryActiveAppearanceTheme.useQuery(undefined, {
    placeholderData: (previous) => previous,
  });
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingThemeId, setPendingThemeId] = useState<string | null>(null);

  const syncActiveThemeCache = (theme: { id: string; isActive?: boolean }) => {
    utils.appearanceThemeRouter.queryActiveAppearanceTheme.setData(undefined, theme as never);
    utils.appearanceThemeRouter.queryAppearanceThemes.setData(undefined, (current) => {
      if (!Array.isArray(current)) return current;
      return current.map((entry) => {
        const id = typeof entry?.id === 'string' ? entry.id : '';
        return { ...entry, isActive: id === theme.id };
      });
    });
  };

  const activateTheme = trpc.appearanceThemeRouter.activateAppearanceTheme.useMutation({
    onSuccess: (theme) => {
      syncActiveThemeCache(theme as unknown as { id: string; name: string; isActive?: boolean });
      setPendingThemeId(null);
      setMessage(uiText('console.theme.selected.f51330', { value0: (theme as unknown as { name: string }).name }));
      // Reconcile the shared cache with the persisted server state. `setData`
      // alone leaves an optimistic value that can diverge from the database and
      // only "reverts" on the next app launch; re-fetching surfaces the true
      // persisted selection immediately so a failed/partial write cannot linger.
      void utils.appearanceThemeRouter.queryActiveAppearanceTheme.invalidate();
      void utils.appearanceThemeRouter.queryAppearanceThemes.invalidate();
    },
    onError: () => {
      setPendingThemeId(null);
    },
  });
  const deleteTheme = trpc.appearanceThemeRouter.deleteAppearanceTheme.useMutation({
    onSuccess: () => {
      void utils.appearanceThemeRouter.queryAppearanceThemes.invalidate();
      void utils.appearanceThemeRouter.queryActiveAppearanceTheme.invalidate();
      setMessage(uiText('components.theme.deleted.355e4a'));
    },
  });
  const saveThemeMutation = trpc.appearanceThemeRouter.saveAppearanceTheme.useMutation({
    onSuccess: (theme) => {
      void utils.appearanceThemeRouter.queryAppearanceThemes.invalidate();
      void utils.appearanceThemeRouter.queryActiveAppearanceTheme.invalidate();
      setMessage(uiText('console.theme.saved.725c57', { value0: String(theme.name ?? '') }));
    },
  });

  const activeThemeIdFromQuery = typeof activeThemeQuery.data?.id === 'string' ? activeThemeQuery.data.id : undefined;
  const {
    activeThemeId: activeThemeIdFromList,
    availableThemes,
    localThemes,
  } = useMemo(() => buildAppearanceThemesModel(themesQuery.data, activeThemeIdFromQuery), [themesQuery.data, activeThemeIdFromQuery]);
  const activeThemeId = pendingThemeId ?? activeThemeIdFromQuery ?? activeThemeIdFromList;
  const busy = activateTheme.isPending || deleteTheme.isPending || saveThemeMutation.isPending;

  const selectTheme = async (id: string) => {
    if (!id || activateTheme.isPending) return;
    setErrorMessage(null);
    setMessage(null);
    setPendingThemeId(id);
    try {
      await activateTheme.mutateAsync({ id });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : uiText('console.could.not.select.the.theme.df124c'));
    }
  };

  const removeTheme = async (id: string) => {
    setErrorMessage(null);
    setMessage(null);
    try {
      await deleteTheme.mutateAsync({ id });
      return true;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : uiText('console.could.not.delete.the.theme.685376'));
      return false;
    }
  };

  const saveTheme = async (draft: ThemeDraft): Promise<LocalAppearanceTheme | null> => {
    setErrorMessage(null);
    setMessage(null);
    const artifact = themeDraftToArtifact(draft);
    const validationError = validateThemeArtifact(artifact);
    if (validationError) {
      setErrorMessage(validationError);
      return null;
    }

    try {
      const savedTheme = await saveThemeMutation.mutateAsync({ ...artifact, id: draft.id });
      return mapLocalAppearanceThemes([savedTheme])[0] ?? null;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : uiText('console.could.not.save.the.theme.16dde5'));
      return null;
    }
  };

  return {
    clearError: () => setErrorMessage(null),
    activeThemeId,
    availableThemes,
    busy,
    errorMessage,
    isLoading: themesQuery.isLoading,
    localThemes,
    message,
    removeTheme,
    saveTheme,
    selectTheme,
  };
}
