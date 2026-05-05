import { createContext, type ReactNode, useCallback, useContext, useMemo } from 'react';
import {
  type AppearanceFileIconName,
  type AppearanceSettings,
  type AppearanceWorkspacePreferences,
  BUILTIN_COLOR_THEME_ID,
  BUILTIN_ICON_THEME_ID,
  type ColorThemeManifest,
  DEFAULT_CODE_HIDDEN_FILE_PATTERNS,
} from '@/server/shared/schemas/appearance-schemas';
import { trpc } from '../service';

export type WorkspacePreferences = AppearanceWorkspacePreferences;

export const DEFAULT_WORKSPACE_PREFERENCES: WorkspacePreferences = {
  workspaceNavPlacement: 'left',
  codeActivityPlacement: 'left',
  codeChatPlacement: 'right',
  codeHideConfiguredFiles: true,
  codeShowGitIgnoredFiles: false,
  codeHiddenFilePatterns: [...DEFAULT_CODE_HIDDEN_FILE_PATTERNS],
};

type ActiveTheme = {
  id: string;
  name: string;
  type: 'theme';
  modeHint: 'light' | 'dark';
  tokens: Record<string, string>;
} | null;

type ActiveIconTheme = {
  id: string;
  name: string;
  type: 'iconTheme';
  fileIcons: Record<string, AppearanceFileIconName>;
  folderIcons: Record<string, AppearanceFileIconName>;
  fallback: {
    file: AppearanceFileIconName;
    folder: AppearanceFileIconName;
    folderOpen: AppearanceFileIconName;
  };
} | null;

interface WorkspacePreferencesContextValue {
  preferences: WorkspacePreferences;
  activeTheme: ActiveTheme;
  activeIconTheme: ActiveIconTheme;
  appearanceSettings: AppearanceSettings;
  colorThemes: ColorThemeManifest[];
  selectedColorThemeId: string;
  isLoading: boolean;
  updatePreferences: (preferences: Partial<WorkspacePreferences>) => void;
  applyTheme: (id: string | null) => void;
  selectColorTheme: (id: string) => void;
  applyIconTheme: (id: string | null) => void;
}

const WorkspacePreferencesContext = createContext<WorkspacePreferencesContextValue | null>(null);

export function WorkspacePreferencesProvider({ children }: { children: ReactNode }) {
  const utils = trpc.useUtils();
  const activeQuery = trpc.appearanceRouter.getActiveAppearance.useQuery(undefined, { staleTime: 30_000 });
  const appearanceSettingsQuery = trpc.appearanceRouter.getAppearanceSettings.useQuery(undefined, { staleTime: 30_000 });
  const colorThemesQuery = trpc.appearanceRouter.listAvailableColorThemes.useQuery(undefined, { staleTime: 30_000 });
  const invalidateAppearanceTheme = useCallback(() => {
    void utils.appearanceRouter.getActiveAppearance.invalidate();
    void utils.appearanceRouter.getAppearanceSettings.invalidate();
    void utils.appearanceRouter.getEffectiveColorTheme.invalidate();
  }, [utils]);
  const invalidateAppearanceIconTheme = useCallback(() => {
    void utils.appearanceRouter.getActiveAppearance.invalidate();
    void utils.appearanceRouter.getAppearanceSettings.invalidate();
    void utils.appearanceRouter.getEffectiveIconThemeForSpace.invalidate();
    void utils.appearanceRouter.resolveIcons.invalidate();
    void utils.appearanceRouter.listIconThemes.invalidate();
  }, [utils]);
  const updatePreferencesMutation = trpc.appearanceRouter.updateWorkspacePreferences.useMutation({
    onMutate: async (nextPreferences) => {
      await utils.appearanceRouter.getActiveAppearance.cancel();
      const previousActiveAppearance = utils.appearanceRouter.getActiveAppearance.getData();
      utils.appearanceRouter.getActiveAppearance.setData(undefined, (current) =>
        current
          ? {
              ...current,
              preferences: {
                ...current.preferences,
                ...nextPreferences,
              },
            }
          : current,
      );
      return { previousActiveAppearance };
    },
    onError: (_error, _nextPreferences, context) => {
      if (context?.previousActiveAppearance) utils.appearanceRouter.getActiveAppearance.setData(undefined, context.previousActiveAppearance);
    },
    onSettled: () => void utils.appearanceRouter.getActiveAppearance.invalidate(),
  });
  const updateAppearanceSettingsMutation = trpc.appearanceRouter.updateAppearanceSettings.useMutation({
    onSuccess: invalidateAppearanceTheme,
  });
  const applyThemeMutation = trpc.appearanceRouter.applyTheme.useMutation({
    onSuccess: invalidateAppearanceTheme,
  });
  const resetThemeMutation = trpc.appearanceRouter.resetTheme.useMutation({
    onSuccess: invalidateAppearanceTheme,
  });
  const applyIconThemeMutation = trpc.appearanceRouter.applyIconTheme.useMutation({
    onSuccess: invalidateAppearanceIconTheme,
  });
  const resetIconThemeMutation = trpc.appearanceRouter.resetIconTheme.useMutation({
    onSuccess: invalidateAppearanceIconTheme,
  });

  const preferences = activeQuery.data?.preferences ?? DEFAULT_WORKSPACE_PREFERENCES;
  const activeTheme = activeQuery.data?.theme ?? null;
  const activeIconTheme = activeQuery.data?.iconTheme ?? null;
  const colorThemes = colorThemesQuery.data ?? [];
  const appearanceSettings = appearanceSettingsQuery.data ?? {
    colorThemeId: BUILTIN_COLOR_THEME_ID,
    iconThemeBySpace: { default: BUILTIN_ICON_THEME_ID },
  };
  const selectedColorThemeId = colorThemes.some((colorTheme) => colorTheme.id === appearanceSettings.colorThemeId)
    ? appearanceSettings.colorThemeId
    : BUILTIN_COLOR_THEME_ID;

  const updatePreferences = useCallback(
    (next: Partial<WorkspacePreferences>) => {
      updatePreferencesMutation.mutate(next);
    },
    [updatePreferencesMutation],
  );

  const applyTheme = useCallback(
    (id: string | null) => {
      if (id) applyThemeMutation.mutate({ id });
      else resetThemeMutation.mutate();
    },
    [applyThemeMutation, resetThemeMutation],
  );

  const selectColorTheme = useCallback(
    (id: string) => {
      updateAppearanceSettingsMutation.mutate({ colorThemeId: id });
    },
    [updateAppearanceSettingsMutation],
  );

  const applyIconTheme = useCallback(
    (id: string | null) => {
      if (id) applyIconThemeMutation.mutate({ id });
      else resetIconThemeMutation.mutate();
    },
    [applyIconThemeMutation, resetIconThemeMutation],
  );

  const value = useMemo<WorkspacePreferencesContextValue>(
    () => ({
      preferences,
      activeTheme,
      activeIconTheme,
      appearanceSettings,
      colorThemes,
      selectedColorThemeId,
      isLoading: activeQuery.isLoading,
      updatePreferences,
      applyTheme,
      selectColorTheme,
      applyIconTheme,
    }),
    [
      preferences,
      activeTheme,
      activeIconTheme,
      appearanceSettings,
      colorThemes,
      selectedColorThemeId,
      activeQuery.isLoading,
      updatePreferences,
      applyTheme,
      selectColorTheme,
      applyIconTheme,
    ],
  );

  return <WorkspacePreferencesContext.Provider value={value}>{children}</WorkspacePreferencesContext.Provider>;
}

export function useWorkspacePreferences(): WorkspacePreferencesContextValue {
  const ctx = useContext(WorkspacePreferencesContext);
  if (!ctx) throw new Error('useWorkspacePreferences must be used within WorkspacePreferencesProvider');
  return ctx;
}
