import { createContext, type ReactNode, useCallback, useContext, useMemo } from 'react';
import type { AppearanceFileIconName, AppearanceWorkspacePreferences } from '@/server/shared/schemas/appearance-schemas';
import { trpc } from '../service';

export type WorkspacePreferences = AppearanceWorkspacePreferences;

export const DEFAULT_WORKSPACE_PREFERENCES: WorkspacePreferences = {
  workspaceNavPlacement: 'left',
  codeActivityPlacement: 'left',
  codeChatPlacement: 'right',
  codePanelPlacement: 'bottom',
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
  isLoading: boolean;
  updatePreferences: (preferences: Partial<WorkspacePreferences>) => void;
  applyTheme: (id: string | null) => void;
  applyIconTheme: (id: string | null) => void;
  fileIconFor: (name: string, isDirectory: boolean, isExpanded?: boolean) => AppearanceFileIconName;
}

const WorkspacePreferencesContext = createContext<WorkspacePreferencesContextValue | null>(null);

export function WorkspacePreferencesProvider({ children }: { children: ReactNode }) {
  const utils = trpc.useUtils();
  const activeQuery = trpc.appearanceRouter.getActiveAppearance.useQuery(undefined, { staleTime: 30_000 });
  const updatePreferencesMutation = trpc.appearanceRouter.updateWorkspacePreferences.useMutation({
    onSuccess: () => void utils.appearanceRouter.getActiveAppearance.invalidate(),
  });
  const applyThemeMutation = trpc.appearanceRouter.applyTheme.useMutation({
    onSuccess: () => void utils.appearanceRouter.getActiveAppearance.invalidate(),
  });
  const resetThemeMutation = trpc.appearanceRouter.resetTheme.useMutation({
    onSuccess: () => void utils.appearanceRouter.getActiveAppearance.invalidate(),
  });
  const applyIconThemeMutation = trpc.appearanceRouter.applyIconTheme.useMutation({
    onSuccess: () => void utils.appearanceRouter.getActiveAppearance.invalidate(),
  });
  const resetIconThemeMutation = trpc.appearanceRouter.resetIconTheme.useMutation({
    onSuccess: () => void utils.appearanceRouter.getActiveAppearance.invalidate(),
  });

  const preferences = activeQuery.data?.preferences ?? DEFAULT_WORKSPACE_PREFERENCES;
  const activeTheme = activeQuery.data?.theme ?? null;
  const activeIconTheme = activeQuery.data?.iconTheme ?? null;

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

  const applyIconTheme = useCallback(
    (id: string | null) => {
      if (id) applyIconThemeMutation.mutate({ id });
      else resetIconThemeMutation.mutate();
    },
    [applyIconThemeMutation, resetIconThemeMutation],
  );

  const fileIconFor = useCallback(
    (name: string, isDirectory: boolean, isExpanded = false): AppearanceFileIconName => {
      if (!activeIconTheme) return isDirectory ? 'Folder' : 'File';
      if (isDirectory) return activeIconTheme.folderIcons[name] ?? (isExpanded ? activeIconTheme.fallback.folderOpen : activeIconTheme.fallback.folder);
      const normalized = name.toLowerCase();
      const ext = normalized.includes('.') ? `.${normalized.split('.').pop()}` : normalized;
      return activeIconTheme.fileIcons[normalized] ?? activeIconTheme.fileIcons[ext] ?? activeIconTheme.fallback.file;
    },
    [activeIconTheme],
  );

  const value = useMemo<WorkspacePreferencesContextValue>(
    () => ({
      preferences,
      activeTheme,
      activeIconTheme,
      isLoading: activeQuery.isLoading,
      updatePreferences,
      applyTheme,
      applyIconTheme,
      fileIconFor,
    }),
    [preferences, activeTheme, activeIconTheme, activeQuery.isLoading, updatePreferences, applyTheme, applyIconTheme, fileIconFor],
  );

  return <WorkspacePreferencesContext.Provider value={value}>{children}</WorkspacePreferencesContext.Provider>;
}

export function useWorkspacePreferences(): WorkspacePreferencesContextValue {
  const ctx = useContext(WorkspacePreferencesContext);
  if (!ctx) throw new Error('useWorkspacePreferences must be used within WorkspacePreferencesProvider');
  return ctx;
}
