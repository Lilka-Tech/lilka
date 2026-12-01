import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { trpcClient } from '@/client/lilka/service';

const CODE_PROJECT_ROOT_KEY = 'lilka:code:projectRoot';

export type ProjectRootStatus = 'idle' | 'loading' | 'ready' | 'error' | 'unconfigured';

interface ProjectContextValue {
  /** Canonical resolved path used for explorer/editor APIs once validated. */
  projectRoot: string;
  /** Raw configured path (project localFolderPath or global picker choice). */
  configuredProjectRoot: string;
  /** When set, filesystem APIs reject paths outside this root (project-scoped Code only). */
  workspaceBoundaryRoot?: string;
  projectRootStatus: ProjectRootStatus;
  projectRootError: string | null;
  isProjectScoped: boolean;
  projectId?: string;
  setProjectRoot: (path: string) => void;
  projectName: string;
}

const ProjectContext = createContext<ProjectContextValue | null>(null);

function readStoredProjectRoot(): string {
  try {
    return localStorage.getItem(CODE_PROJECT_ROOT_KEY) ?? '';
  } catch {
    return '';
  }
}

function writeStoredProjectRoot(path: string): void {
  try {
    if (path) localStorage.setItem(CODE_PROJECT_ROOT_KEY, path);
    else localStorage.removeItem(CODE_PROJECT_ROOT_KEY);
  } catch {
    /* ignore storage failures */
  }
}

function projectNameFromPath(path: string): string {
  if (!path) return '';
  const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '');
  if (normalized === '~') return 'Home';
  const lastSlash = normalized.lastIndexOf('/');
  return lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
}

export function ProjectProvider({
  children,
  overrideProjectRoot,
  workspaceBoundaryRoot,
  projectScopeId,
}: {
  children: ReactNode;
  overrideProjectRoot?: string;
  workspaceBoundaryRoot?: string;
  /** When set, the workspace root comes only from the project — never global localStorage. */
  projectScopeId?: string;
}) {
  const isProjectScoped = projectScopeId !== undefined;
  const [projectRootState, setProjectRootState] = useState(() => (isProjectScoped ? '' : readStoredProjectRoot()));
  const [projectRootStatus, setProjectRootStatus] = useState<ProjectRootStatus>('idle');
  const [projectRootError, setProjectRootError] = useState<string | null>(null);
  const [resolvedProjectRoot, setResolvedProjectRoot] = useState('');
  const [resolvedConfiguration, setResolvedConfiguration] = useState<string | null>(null);

  const configuredProjectRoot = isProjectScoped ? (overrideProjectRoot ?? '') : overrideProjectRoot !== undefined ? overrideProjectRoot : projectRootState;
  const configurationKey = `${configuredProjectRoot.trim()}\0${workspaceBoundaryRoot?.trim() || configuredProjectRoot.trim()}`;

  const setProjectRoot = useCallback(
    (path: string) => {
      if (isProjectScoped) return;
      setProjectRootState(path);
      if (overrideProjectRoot === undefined) {
        writeStoredProjectRoot(path);
      }
    },
    [isProjectScoped, overrideProjectRoot],
  );

  useEffect(() => {
    const trimmed = configuredProjectRoot.trim();
    setResolvedConfiguration(configurationKey);
    if (!trimmed) {
      setResolvedProjectRoot('');
      setProjectRootError(null);
      setProjectRootStatus('unconfigured');
      return;
    }

    let cancelled = false;
    setProjectRootStatus('loading');
    setProjectRootError(null);

    const boundary = workspaceBoundaryRoot?.trim() || trimmed;
    void trpcClient.filesystemRouter.getFileStat
      .query({ path: trimmed, projectRoot: boundary })
      .then((stat) => {
        if (cancelled) return;
        if (!stat.isDirectory) {
          setResolvedProjectRoot('');
          setProjectRootStatus('error');
          setProjectRootError(uiText('code.is.not.an.accessible.folder.bb3273', { value0: trimmed }));
          return;
        }
        const canonicalPath = stat.path || trimmed;
        setResolvedProjectRoot(canonicalPath);
        setProjectRootStatus('ready');
        setProjectRootError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setResolvedProjectRoot('');
        setProjectRootStatus('error');
        setProjectRootError(err instanceof Error ? err.message : uiText('code.could.not.access.the.project.folder.267116'));
      });

    return () => {
      cancelled = true;
    };
  }, [configuredProjectRoot, workspaceBoundaryRoot, configurationKey]);

  // Never pair a previous checkout with the newly selected filesystem boundary,
  // including the render before the validation effect runs.
  const resolutionMatches = resolvedConfiguration === configurationKey;
  const currentRootStatus = resolutionMatches ? projectRootStatus : configuredProjectRoot.trim() ? 'loading' : 'unconfigured';
  const currentRootError = resolutionMatches ? projectRootError : null;
  const projectRoot = currentRootStatus === 'ready' ? resolvedProjectRoot : '';
  const projectName = useMemo(() => projectNameFromPath(projectRoot || configuredProjectRoot), [configuredProjectRoot, projectRoot]);

  const value = useMemo(
    (): ProjectContextValue => ({
      projectRoot,
      configuredProjectRoot,
      // Keep scoped requests bounded while canonical root validation is pending or failed.
      workspaceBoundaryRoot: isProjectScoped
        ? workspaceBoundaryRoot?.trim() || configuredProjectRoot.trim() || undefined
        : projectRoot
          ? (workspaceBoundaryRoot ?? projectRoot)
          : undefined,
      projectRootStatus: currentRootStatus,
      projectRootError: currentRootError,
      isProjectScoped,
      projectId: projectScopeId,
      setProjectRoot,
      projectName,
    }),
    [
      configuredProjectRoot,
      isProjectScoped,
      projectName,
      projectRoot,
      currentRootError,
      currentRootStatus,
      projectScopeId,
      setProjectRoot,
      workspaceBoundaryRoot,
    ],
  );

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProject() {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error('useProject must be used within ProjectProvider');
  return ctx;
}
