import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  type AppearanceFileIconName,
  type AppearanceSettings,
  type AppearanceWorkspacePreferences,
  AppearanceWorkspacePreferencesSchema,
  BUILTIN_COLOR_THEME_ID,
  BUILTIN_ICON_THEME_ID,
  CodeActivityPlacementSchema,
  CodeChatPlacementSchema,
  CodeExplorerTreeDensitySchema,
  CodeExplorerViewModeSchema,
  CodePanelPlacementSchema,
  type ColorThemeManifest,
  WorkspaceNavPlacementSchema,
} from '@/server/shared/schemas/appearance-schemas';
import { trpc } from '../service';

const DEFAULT_CODE_HIDDEN_FILE_PATTERNS: readonly string[] = ['node_modules', '.git', '.DS_Store', 'dist', 'build', '.cache', '.next', '.nuxt'];

export type WorkspacePreferences = AppearanceWorkspacePreferences;

export const DEFAULT_WORKSPACE_PREFERENCES: WorkspacePreferences = {
  workspaceNavPlacement: 'left',
  codeActivityPlacement: 'left',
  codeChatPlacement: 'right',
  codePanelPlacement: 'bottom',
  codeHideConfiguredFiles: true,
  codeShowGitIgnoredFiles: false,
  codeHiddenFilePatterns: [...DEFAULT_CODE_HIDDEN_FILE_PATTERNS],
  codeExplorerViewMode: 'tree',
  codeExplorerTreeDensity: 'default',
  workShowGitTab: true,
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
export const WORKSPACE_PREFERENCES_STORAGE_KEY = 'lilka:workspace-preferences';

function readStoredPreferencePayload(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export function normalizeWorkspacePreferences(value: unknown): WorkspacePreferences {
  if (!isRecord(value)) return { ...DEFAULT_WORKSPACE_PREFERENCES };

  const next: WorkspacePreferences = { ...DEFAULT_WORKSPACE_PREFERENCES };
  const workspaceNavPlacement = WorkspaceNavPlacementSchema.safeParse(value.workspaceNavPlacement);
  if (workspaceNavPlacement.success) next.workspaceNavPlacement = workspaceNavPlacement.data;

  const codeActivityPlacement = CodeActivityPlacementSchema.safeParse(value.codeActivityPlacement);
  if (codeActivityPlacement.success) next.codeActivityPlacement = codeActivityPlacement.data;

  const codeChatPlacement = CodeChatPlacementSchema.safeParse(value.codeChatPlacement);
  if (codeChatPlacement.success) next.codeChatPlacement = codeChatPlacement.data;

  const codePanelPlacement = CodePanelPlacementSchema.safeParse(value.codePanelPlacement);
  if (codePanelPlacement.success) next.codePanelPlacement = codePanelPlacement.data;

  if (typeof value.codeHideConfiguredFiles === 'boolean') next.codeHideConfiguredFiles = value.codeHideConfiguredFiles;
  if (typeof value.codeShowGitIgnoredFiles === 'boolean') next.codeShowGitIgnoredFiles = value.codeShowGitIgnoredFiles;
  if (Array.isArray(value.codeHiddenFilePatterns)) {
    next.codeHiddenFilePatterns = value.codeHiddenFilePatterns.filter((pattern): pattern is string => typeof pattern === 'string');
  }

  const codeExplorerViewMode = CodeExplorerViewModeSchema.safeParse(value.codeExplorerViewMode);
  if (codeExplorerViewMode.success) next.codeExplorerViewMode = codeExplorerViewMode.data;

  const codeExplorerTreeDensity = CodeExplorerTreeDensitySchema.safeParse(value.codeExplorerTreeDensity);
  if (codeExplorerTreeDensity.success) next.codeExplorerTreeDensity = codeExplorerTreeDensity.data;

  if (typeof value.workShowGitTab === 'boolean') next.workShowGitTab = value.workShowGitTab;

  return next;
}

export function readStoredPreferences(): WorkspacePreferences {
  try {
    return normalizeWorkspacePreferences(readStoredPreferencePayload(localStorage.getItem(WORKSPACE_PREFERENCES_STORAGE_KEY)));
  } catch {
    return { ...DEFAULT_WORKSPACE_PREFERENCES };
  }
}

export function WorkspacePreferencesProvider({ children }: { children: ReactNode }) {
  const utils = trpc.useUtils();
  const [preferences, setPreferences] = useState<WorkspacePreferences>(readStoredPreferences);
  const activeThemeQuery = trpc.appearanceThemeRouter.queryActiveAppearanceTheme.useQuery(undefined, { staleTime: 30_000 });
  const activeIconQuery = trpc.appearanceIconRouter.queryActiveAppearanceIcon.useQuery(undefined, { staleTime: 30_000 });
  const colorThemesQuery = trpc.appearanceThemeRouter.queryAppearanceThemes.useQuery(undefined, { staleTime: 30_000 });

  const invalidateAppearanceTheme = useCallback(() => {
    void utils.appearanceThemeRouter.queryActiveAppearanceTheme.invalidate();
    void utils.appearanceThemeRouter.queryAppearanceThemes.invalidate();
  }, [utils]);
  const invalidateAppearanceIconTheme = useCallback(() => {
    void utils.appearanceIconRouter.queryActiveAppearanceIcon.invalidate();
    void utils.appearanceIconRouter.queryAppearanceIcons.invalidate();
    void utils.appearanceIconRouter.resolveAppearanceIcons.invalidate();
  }, [utils]);
  const applyThemeMutation = trpc.appearanceThemeRouter.activateAppearanceTheme.useMutation({
    onSuccess: invalidateAppearanceTheme,
  });
  const applyIconThemeMutation = trpc.appearanceIconRouter.activateAppearanceIcon.useMutation({
    onSuccess: invalidateAppearanceIconTheme,
  });

  useEffect(() => {
    try {
      localStorage.setItem(WORKSPACE_PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      /* localStorage may be unavailable; ignore */
    }
  }, [preferences]);

  const activeThemeData = activeThemeQuery.data as { id?: unknown; name?: unknown; marketplaceId?: unknown; tokens?: unknown; preview?: unknown } | undefined;
  const activeIconData = activeIconQuery.data as { id?: unknown; name?: unknown } | undefined;
  const activeTheme: ActiveTheme = activeThemeData
    ? {
        id: readString(activeThemeData.id, BUILTIN_COLOR_THEME_ID),
        name: readString(activeThemeData.name, 'Lilka Theme'),
        type: 'theme' as const,
        modeHint: 'dark' as const,
        tokens: readStringRecord(activeThemeData.tokens),
      }
    : null;
  const activeIconTheme: ActiveIconTheme = activeIconData
    ? {
        id: readString(activeIconData.id, BUILTIN_ICON_THEME_ID),
        name: readString(activeIconData.name, 'Lilka Icons'),
        type: 'iconTheme' as const,
        fileIcons: {},
        folderIcons: {},
        fallback: {
          file: 'File' as const,
          folder: 'Folder' as const,
          folderOpen: 'Folder' as const,
        },
      }
    : null;
  const colorThemes = useMemo<ColorThemeManifest[]>(
    () =>
      ((colorThemesQuery.data ?? []) as Array<{ id?: unknown; name?: unknown; marketplaceId?: unknown; tokens?: unknown; preview?: unknown }>).map((theme) => ({
        id: readString(theme.id, BUILTIN_COLOR_THEME_ID),
        label: readString(theme.name, 'Lilka Theme'),
        sourceExtensionId: typeof theme.marketplaceId === 'string' ? `lilka-marketplace:${theme.marketplaceId}` : 'lilka-local:appearance-theme',
        tokens: readStringRecord(theme.tokens),
        preview: isRecord(theme.preview) ? (theme.preview as ColorThemeManifest['preview']) : undefined,
      })),
    [colorThemesQuery.data],
  );
  const appearanceSettings = useMemo<AppearanceSettings>(
    () => ({
      colorThemeId: readString(activeThemeData?.id, BUILTIN_COLOR_THEME_ID),
      iconThemeBySpace: { default: readString(activeIconData?.id, BUILTIN_ICON_THEME_ID) },
    }),
    [activeThemeData?.id, activeIconData?.id],
  );
  const selectedColorThemeId = colorThemes.some((colorTheme) => colorTheme.id === appearanceSettings.colorThemeId)
    ? appearanceSettings.colorThemeId
    : BUILTIN_COLOR_THEME_ID;

  const updatePreferences = useCallback((next: Partial<WorkspacePreferences>) => {
    const parsed = AppearanceWorkspacePreferencesSchema.partial().safeParse(next);
    if (!parsed.success) return;
    setPreferences((current) => AppearanceWorkspacePreferencesSchema.parse({ ...current, ...parsed.data }));
  }, []);

  const applyTheme = useCallback(
    (id: string | null) => {
      if (id) applyThemeMutation.mutate({ id });
    },
    [applyThemeMutation],
  );

  const selectColorTheme = useCallback(
    (id: string) => {
      applyThemeMutation.mutate({ id });
    },
    [applyThemeMutation],
  );

  const applyIconTheme = useCallback(
    (id: string | null) => {
      if (id) applyIconThemeMutation.mutate({ id });
    },
    [applyIconThemeMutation],
  );

  const value = useMemo<WorkspacePreferencesContextValue>(
    () => ({
      preferences,
      activeTheme,
      activeIconTheme,
      appearanceSettings,
      colorThemes,
      selectedColorThemeId,
      isLoading: activeThemeQuery.isLoading || activeIconQuery.isLoading,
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
      activeThemeQuery.isLoading,
      activeIconQuery.isLoading,
      updatePreferences,
      applyTheme,
      selectColorTheme,
      applyIconTheme,
    ],
  );

  return <WorkspacePreferencesContext.Provider value={value}>{children}</WorkspacePreferencesContext.Provider>;
}

export function useOptionalWorkspacePreferences(): WorkspacePreferencesContextValue | null {
  return useContext(WorkspacePreferencesContext);
}

export function useWorkspacePreferences(): WorkspacePreferencesContextValue {
  const ctx = useContext(WorkspacePreferencesContext);
  if (!ctx) throw new Error('useWorkspacePreferences must be used within WorkspacePreferencesProvider');
  return ctx;
}

function readString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function readStringRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
