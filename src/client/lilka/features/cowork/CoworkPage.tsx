import { type CSSProperties, type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { GlobalWorkspaceNotice } from '@/client/lilka/components/molecules/GlobalWorkspaceNotice';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { type FileSystemIconTarget, useFileSystemIconResolver, useResolvedFileSystemIcons } from '@/client/lilka/features/appearance/hooks';
import { FolderBrowser } from '@/client/lilka/features/code/components/organisms/FolderBrowser/FolderBrowser';
import type { ProjectScopedPageProps } from '@/client/lilka/features/projects/types';
import {
  type GitStatusEntry,
  type GitTreeStatus,
  useGitStatusDecorations,
  useWorkspaceFileActions,
  WorkspaceFileContextMenu,
  type WorkspaceFileContextMenuAction,
  workspaceRelativePath,
} from '@/client/lilka/features/workspace-files';
import { trpc, trpcClient } from '@/client/lilka/service';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';
import { CoworkChatPanel } from './components/CoworkChatPanel';
import { type CoworkGroupMode, CoworkHeader, type CoworkViewMode, DEFAULT_GROUP_MODE, GroupToggleButton } from './components/CoworkHeader';
import { DiffPreview } from './components/DiffPreview';
import { FileGrid, type FileGridBucket } from './components/FileGrid';
import { FileList } from './components/FileList/FileList';
import { FilePreview } from './components/FilePreview';
import { PlacesRail } from './components/PlacesRail';
import { createCoworkGitIgnoredPathMatcher } from './coworkGitIgnoredPaths';
import {
  type CoworkFolderFavorite,
  coworkFavoriteKey,
  coworkPathToSegments,
  coworkSegmentsToPath,
  isLockedCoworkFavorite,
  readStoredCoworkFolderFavorites,
  writeStoredCoworkFolderFavorites,
} from './coworkPreferences';
import { isCoworkPathHidden, isCoworkVisiblePath, normalizeCoworkHiddenPath } from './coworkVisibility';
import type { EnrichedFile } from './types';

const rootStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  minHeight: 0,
  minWidth: 0,
  background: 'var(--lk-bg)',
};

const mainColumnStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
};

const bodyStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  minHeight: 0,
};

const gridColumnStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  padding: '20px 24px',
  background: 'var(--lk-bg)',
};

const DAY_MS = 24 * 60 * 60 * 1000;
const COWORK_HIDDEN_PATHS_STORAGE_KEY = 'lilka:cowork:hiddenPaths';
const DEFAULT_COWORK_PATH_SEGMENTS = ['~', 'Documents'];

type CoworkGitStatusResponse = {
  root: string;
  entries: GitStatusEntry[];
  ignoredPaths: string[];
};

function readStoredCoworkHiddenPaths(): string[] {
  try {
    const raw = localStorage.getItem(COWORK_HIDDEN_PATHS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((path): path is string => typeof path === 'string').map(normalizeCoworkHiddenPath) : [];
  } catch {
    return [];
  }
}

function writeStoredCoworkHiddenPaths(paths: string[]): void {
  try {
    localStorage.setItem(COWORK_HIDDEN_PATHS_STORAGE_KEY, JSON.stringify(Array.from(new Set(paths.map(normalizeCoworkHiddenPath)))));
  } catch {
    /* ignore storage failures */
  }
}

/**
 * Bucket enriched files by mtime into Finder-style time groups. Directories
 * are routed into a dedicated "Pastas" bucket so they don't get scattered
 * across time sections (mtime on folders can be misleading).
 */
function bucketFiles(files: EnrichedFile[], now: number): FileGridBucket[] {
  const folders: EnrichedFile[] = [];
  const today: EnrichedFile[] = [];
  const yesterday: EnrichedFile[] = [];
  const week: EnrichedFile[] = [];
  const older: EnrichedFile[] = [];

  for (const f of files) {
    if (f.isDirectory) {
      folders.push(f);
      continue;
    }
    const mtimeMs = f.mtime ? new Date(f.mtime).getTime() : NaN;
    const diffMs = Number.isNaN(mtimeMs) ? Number.POSITIVE_INFINITY : now - mtimeMs;
    const days = diffMs / DAY_MS;
    if (days < 1) today.push(f);
    else if (days < 2) yesterday.push(f);
    else if (days < 7) week.push(f);
    else older.push(f);
  }

  const buckets: FileGridBucket[] = [];
  if (folders.length) buckets.push({ label: 'Pastas', files: folders });
  if (today.length) buckets.push({ label: 'Hoje', files: today });
  if (yesterday.length) buckets.push({ label: 'Ontem', files: yesterday });
  if (week.length) buckets.push({ label: 'Semana passada', files: week });
  if (older.length) buckets.push({ label: 'Mais antigos', files: older });
  return buckets;
}

function bucketFilesByKind(files: EnrichedFile[]): FileGridBucket[] {
  const folders = files.filter((file) => file.isDirectory);
  const filesOnly = files.filter((file) => !file.isDirectory);
  const buckets: FileGridBucket[] = [];
  if (folders.length) buckets.push({ label: 'Pastas', files: folders });
  if (filesOnly.length) buckets.push({ label: 'Arquivos', files: filesOnly });
  return buckets;
}

function bucketFilesByMode(files: EnrichedFile[], mode: CoworkGroupMode, now: number): FileGridBucket[] {
  if (mode === 'none') return files.length ? [{ label: 'Todos', files }] : [];
  if (mode === 'kind') return bucketFilesByKind(files);
  return bucketFiles(files, now);
}

/** Case-insensitive name filter used by the header search input. */
function filterBySearch(files: EnrichedFile[], query: string): EnrichedFile[] {
  const q = query.trim().toLowerCase();
  if (!q) return files;
  return files.filter((f) => f.name.toLowerCase().includes(q));
}

/**
 * CoworkPage — `/cowork` route: Finder-like browser over the user's home
 * directory with a left "Places" rail and a right-side IA chat panel. The
 * layout is:
 *
 *   ┌ CoworkHeader ───────────────────────────────┐
 *   │ ┌ PlacesRail ─┐ ┌ Grid ──────────┐ ┌ Chat ┐ │
 *   │ │             │ │ Hoje / Ontem…  │ │      │ │
 *   └─┴─────────────┴─┴────────────────┴─┴──────┴─┘
 *
 * Boot: starts in Documents, matching the primary Finder-like workspace.
 */
export function CoworkPage({ projectScope = null }: ProjectScopedPageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [harnessConversationId, setHarnessConversationId] = useState<string | null>(null);

  const projectRoot = projectScope?.project?.localFolderPath || '';
  const initialSegments = useMemo(() => {
    if (projectScope) {
      return projectRoot ? coworkPathToSegments(projectRoot) : [];
    }
    return DEFAULT_COWORK_PATH_SEGMENTS;
  }, [projectScope, projectRoot]);

  const [pathSegments, setPathSegments] = useState<string[]>(initialSegments);
  const [history, setHistory] = useState<string[][]>([initialSegments]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<CoworkViewMode>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [chatOpen, setChatOpen] = useState(true);
  const [folderBrowserOpen, setFolderBrowserOpen] = useState(false);
  const utils = trpc.useUtils();

  const handleSelectProject = useCallback(
    (absolutePath: string) => {
      if (projectScope) {
        trpcClient.projectRouter.updateProject.mutate({ id: projectScope.projectId, localFolderPath: absolutePath }).then(() => {
          utils.projectRouter.queryProjects.invalidate();
        });
      }
      setFolderBrowserOpen(false);
    },
    [projectScope, utils.projectRouter.queryProjects],
  );

  useEffect(() => {
    setPathSegments(initialSegments);
    setHistory([initialSegments]);
    setHistoryIdx(0);
  }, [initialSegments]);

  useEffect(() => {
    const conversationId = searchParams.get('conversation');
    if (!conversationId) return;
    setChatOpen(true);
    setHarnessConversationId(conversationId);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('conversation');
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams]);
  const [diffPair, setDiffPair] = useState<{ a: string; b: string } | null>(null);
  const [groupMode, setGroupMode] = useState<CoworkGroupMode>(DEFAULT_GROUP_MODE);
  const [favorites, setFavorites] = useState<CoworkFolderFavorite[]>(readStoredCoworkFolderFavorites);

  const projectFavorites = useMemo(() => {
    if (projectScope && projectScope.project.localFolderPath) {
      return [
        {
          name: projectScope.project.name,
          icon: 'Folder' as IconName,
          segments: coworkPathToSegments(projectScope.project.localFolderPath),
          locked: true,
        },
      ];
    }
    return favorites;
  }, [projectScope, favorites]);

  const [hiddenPaths, setHiddenPaths] = useState<string[]>(readStoredCoworkHiddenPaths);
  const [showHiddenPaths, setShowHiddenPaths] = useState(false);
  const [contextMenu, setContextMenu] = useState<CoworkContextMenuState | null>(null);
  const [previewFile, setPreviewFile] = useState<EnrichedFile | null>(null);
  const reloadTimerRef = useRef<number | null>(null);
  const fileIconFor = useFileSystemIconResolver('cowork');

  const fullPath = coworkSegmentsToPath(pathSegments);
  const folderWatchInput = useMemo(() => ({ path: fullPath, projectRoot: projectRoot || undefined }), [fullPath, projectRoot]);

  const folderEntries = trpc.filesystemRouter.listDirectory.useQuery(
    { path: fullPath, projectRoot: projectRoot || undefined },
    { retry: false, enabled: pathSegments.length > 0 },
  );
  const gitStatus = trpc.gitStatusRouter.queryGitStatus.useQuery({ cwd: fullPath }, { retry: false, enabled: pathSegments.length > 0 });
  const gitStatusData = gitStatus.data as unknown as CoworkGitStatusResponse | undefined;
  const gitRoot = gitStatusData?.root || fullPath;
  const statusEntries = useMemo<GitStatusEntry[]>(() => (gitStatusData?.entries ?? []) as GitStatusEntry[], [gitStatusData?.entries]);
  const ignoredPaths = useMemo<string[]>(() => gitStatusData?.ignoredPaths ?? [], [gitStatusData?.ignoredPaths]);
  const { deletedChildrenForPath, statusForPath } = useGitStatusDecorations(gitRoot, statusEntries, ignoredPaths, {});

  const clearScheduledReload = useCallback(() => {
    if (reloadTimerRef.current === null) return;
    window.clearTimeout(reloadTimerRef.current);
    reloadTimerRef.current = null;
  }, []);

  const reloadFolder = useCallback(() => {
    if (pathSegments.length === 0) return;
    clearScheduledReload();
    void folderEntries.refetch();
    void gitStatus.refetch();
  }, [clearScheduledReload, folderEntries.refetch, gitStatus.refetch, pathSegments.length]);

  const fileActions = useWorkspaceFileActions({
    projectRoot: projectRoot || undefined,
    onActionSettled: reloadFolder,
    onPathDeleted: (path) => {
      setSelectedPath((current) => (current === path ? null : current));
      setPreviewFile((current) => (current?.path === path ? null : current));
      setFavorites((current) => current.filter((favorite) => coworkSegmentsToPath(favorite.segments) !== path || isLockedCoworkFavorite(favorite)));
    },
    onPathMoved: (sourcePath, destinationPath, isDirectory) => {
      setSelectedPath((current) => (current === sourcePath ? destinationPath : current));
      setPreviewFile((current) => (current?.path === sourcePath ? null : current));
      if (coworkSegmentsToPath(pathSegments) === sourcePath) setPathSegments(coworkPathToSegments(destinationPath));
      if (!isDirectory) return;
      setFavorites((current) =>
        current.map((favorite) => {
          if (coworkSegmentsToPath(favorite.segments) !== sourcePath) return favorite;
          return {
            ...favorite,
            name: destinationPath.split('/').pop() ?? favorite.name,
            segments: coworkPathToSegments(destinationPath),
          };
        }),
      );
    },
  });

  const scheduleFolderReload = useCallback(() => {
    if (pathSegments.length === 0 || reloadTimerRef.current !== null) return;
    reloadTimerRef.current = window.setTimeout(() => {
      reloadTimerRef.current = null;
      void folderEntries.refetch();
      void gitStatus.refetch();
    }, 120);
  }, [folderEntries.refetch, gitStatus.refetch, pathSegments.length]);

  trpc.filesystemWatcherRouter.subscribeFolderChanges.useSubscription(folderWatchInput, {
    enabled: pathSegments.length > 0,
    onData: () => scheduleFolderReload(),
    onError: (err) => {
      console.warn(`[cowork] live folder watch failed: ${err.message}`);
    },
  });

  useEffect(() => clearScheduledReload, [clearScheduledReload]);

  useEffect(() => {
    void fullPath;
    clearScheduledReload();
  }, [clearScheduledReload, fullPath]);

  useEffect(() => {
    writeStoredCoworkFolderFavorites(favorites);
  }, [favorites]);

  useEffect(() => {
    writeStoredCoworkHiddenPaths(hiddenPaths);
  }, [hiddenPaths]);

  useEffect(() => {
    if (!contextMenu) return;
    const onDocClick = () => setContextMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setContextMenu(null);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  // History navigation — purely client-side. Pushes segments on navigate.
  const navigate = (next: string[]) => {
    if (projectScope && projectScope.project.localFolderPath) {
      const projectRootSegments = coworkPathToSegments(projectScope.project.localFolderPath);
      if (next.length < projectRootSegments.length || projectRootSegments.some((seg, idx) => next[idx] !== seg)) {
        return;
      }
    }
    // Dedup against current entry; no-op prevents historyIdx from drifting past history.length.
    const current = history[historyIdx];
    if (current && coworkSegmentsToPath(current) === coworkSegmentsToPath(next)) {
      setPathSegments(next);
      setSelectedPath(null);
      return;
    }
    setPathSegments(next);
    setSelectedPath(null);
    setHistory((prev) => [...prev.slice(0, historyIdx + 1), next]);
    setHistoryIdx((i) => i + 1);
  };

  const displayPathSegments = useMemo(() => {
    if (projectScope && projectScope.project.localFolderPath) {
      const projectRootSegments = coworkPathToSegments(projectScope.project.localFolderPath);
      const startsWithRoot = projectRootSegments.every((seg, idx) => pathSegments[idx] === seg);
      if (startsWithRoot) {
        const relativeSegments = pathSegments.slice(projectRootSegments.length);
        return [projectScope.project.name, ...relativeSegments];
      }
    }
    return pathSegments;
  }, [projectScope, pathSegments]);

  const handleNavigate = (nextDisplaySegments: string[]) => {
    if (projectScope && projectScope.project.localFolderPath) {
      const projectRootSegments = coworkPathToSegments(projectScope.project.localFolderPath);
      const relativeSegments = nextDisplaySegments.slice(1);
      const actualSegments = [...projectRootSegments, ...relativeSegments];
      navigate(actualSegments);
    } else {
      navigate(nextDisplaySegments);
    }
  };

  const goBack = () => {
    if (historyIdx <= 0) return;
    const idx = historyIdx - 1;
    setHistoryIdx(idx);
    const target = history[idx];
    if (target) {
      setPathSegments(target);
      setSelectedPath(null);
    }
  };
  const goForward = () => {
    if (historyIdx >= history.length - 1) return;
    const idx = historyIdx + 1;
    setHistoryIdx(idx);
    const target = history[idx];
    if (target) {
      setPathSegments(target);
      setSelectedPath(null);
    }
  };

  // Derived view data: raw listing → search box → selected grouping.
  const listedFiles = (folderEntries.data ?? []) as unknown as EnrichedFile[];
  const deletedFiles = useMemo<EnrichedFile[]>(
    () =>
      deletedChildrenForPath(fullPath).map((node) => ({
        path: node.path,
        name: node.name,
        isDirectory: false,
      })),
    [deletedChildrenForPath, fullPath],
  );
  const allFiles = useMemo(() => {
    const listedPaths = new Set(listedFiles.map((file) => file.path));
    return [...listedFiles, ...deletedFiles.filter((file) => !listedPaths.has(file.path))];
  }, [deletedFiles, listedFiles]);
  const hiddenPathSet = useMemo(() => new Set(hiddenPaths.map(normalizeCoworkHiddenPath)), [hiddenPaths]);
  const isGitIgnoredFile = useMemo(() => createCoworkGitIgnoredPathMatcher(gitRoot, ignoredPaths, statusEntries), [gitRoot, ignoredPaths, statusEntries]);
  const visibleFiles = useMemo(
    () => allFiles.filter((file) => isCoworkVisiblePath(file.path, showHiddenPaths, hiddenPathSet, isGitIgnoredFile)),
    [allFiles, hiddenPathSet, isGitIgnoredFile, showHiddenPaths],
  );
  const filteredFiles = useMemo(() => filterBySearch(visibleFiles, searchQuery), [searchQuery, visibleFiles]);
  const buckets = useMemo(() => bucketFilesByMode(filteredFiles, groupMode, Date.now()), [filteredFiles, groupMode]);
  const favoritePaths = useMemo(() => new Set(favorites.map(coworkFavoriteKey)), [favorites]);
  const iconTargets = useMemo<FileSystemIconTarget[]>(
    () => [
      ...filteredFiles.map((file) => ({
        key: file.path,
        name: file.name,
        isDirectory: file.isDirectory,
        path: file.path,
        isExpanded: false,
      })),
      ...favorites.map((favorite) => {
        const path = coworkSegmentsToPath(favorite.segments);
        const active = coworkSegmentsToPath(pathSegments) === path;
        return {
          key: `favorite:${path}`,
          name: favorite.name,
          isDirectory: true,
          path,
          isExpanded: active,
        };
      }),
    ],
    [favorites, filteredFiles, pathSegments],
  );
  const resolvedIcons = useResolvedFileSystemIcons('cowork', iconTargets);
  const iconForFile = useCallback((file: EnrichedFile): IconName => fileIconFor(file.name, file.isDirectory), [fileIconFor]);
  const resolvedIconForFile = useCallback((file: EnrichedFile): ResolvedIcon | undefined => resolvedIcons.get(file.path), [resolvedIcons]);
  const chatFileCandidates = useMemo(
    () =>
      filteredFiles
        .filter((file) => !file.isDirectory)
        .slice(0, 100)
        .map((file) => ({
          path: file.path,
          name: file.name,
          isDirectory: file.isDirectory,
          icon: iconForFile(file),
          resolvedIcon: resolvedIconForFile(file),
        })),
    [filteredFiles, iconForFile, resolvedIconForFile],
  );
  const gitStatusForFile = useCallback((file: EnrichedFile): GitTreeStatus | null => statusForPath(file.path, file.isDirectory), [statusForPath]);
  const iconForFavorite = useCallback((favorite: CoworkFolderFavorite, active: boolean): IconName => fileIconFor(favorite.name, true, active), [fileIconFor]);
  const resolvedIconForFavorite = useCallback(
    (favorite: CoworkFolderFavorite): ResolvedIcon | undefined => resolvedIcons.get(`favorite:${coworkSegmentsToPath(favorite.segments)}`),
    [resolvedIcons],
  );

  const selectedFile = useMemo(() => (selectedPath ? (visibleFiles.find((f) => f.path === selectedPath) ?? null) : null), [selectedPath, visibleFiles]);

  // Candidate duplicate for the selected file: another same-size file with a
  // matching duplicate suffix in the current listing.
  const duplicateCandidate = useMemo(() => {
    if (!selectedFile || selectedFile.isDirectory) return null;
    return (
      visibleFiles.find(
        (f) =>
          !f.isDirectory &&
          f.path !== selectedFile.path &&
          f.size === selectedFile.size &&
          nameWithoutDuplicateMarker(f.name) === nameWithoutDuplicateMarker(selectedFile.name),
      ) ?? null
    );
  }, [selectedFile, visibleFiles]);

  const favoriteForFile = (file: EnrichedFile): CoworkFolderFavorite => ({
    name: file.name,
    icon: 'Folder',
    segments: coworkPathToSegments(file.path),
  });

  const isFavoriteFile = (file: EnrichedFile): boolean => favoritePaths.has(coworkFavoriteKey(favoriteForFile(file)));
  const visibleFavoritePaths = new Set(filteredFiles.filter((file) => file.isDirectory && isFavoriteFile(file)).map((file) => file.path));

  const toggleFavorite = (file: EnrichedFile) => {
    if (!file.isDirectory) return;
    const favorite = favoriteForFile(file);
    const key = coworkFavoriteKey(favorite);
    setFavorites((current) =>
      current.some((item) => coworkFavoriteKey(item) === key)
        ? current.filter((item) => coworkFavoriteKey(item) !== key || isLockedCoworkFavorite(item))
        : [...current, favorite],
    );
    setContextMenu(null);
  };

  const hideFile = (file: EnrichedFile) => {
    setHiddenPaths((current) => Array.from(new Set([...current, normalizeCoworkHiddenPath(file.path)])));
    setSelectedPath((current) => (current === file.path ? null : current));
    setPreviewFile((current) => (current?.path === file.path ? null : current));
    setContextMenu(null);
  };

  const unhideFile = (file: EnrichedFile) => {
    const normalized = normalizeCoworkHiddenPath(file.path);
    setHiddenPaths((current) => current.filter((path) => normalizeCoworkHiddenPath(path) !== normalized));
    setContextMenu(null);
  };

  const openFileMenu = (file: EnrichedFile, event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    setSelectedPath(file.path);
    setContextMenu({ kind: 'file', file, x: event.clientX, y: event.clientY });
  };

  const openFavoriteMenu = (favorite: CoworkFolderFavorite, event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    setContextMenu({ kind: 'favorite', favorite, x: event.clientX, y: event.clientY });
  };

  const removeFavorite = (favorite: CoworkFolderFavorite) => {
    if (isLockedCoworkFavorite(favorite)) {
      setContextMenu(null);
      return;
    }
    const key = coworkFavoriteKey(favorite);
    setFavorites((current) => current.filter((item) => coworkFavoriteKey(item) !== key || isLockedCoworkFavorite(item)));
    setContextMenu(null);
  };

  const openFileEntry = (file: EnrichedFile) => {
    if (file.isDirectory) {
      navigate(coworkPathToSegments(file.path));
      return;
    }
    setPreviewFile(file);
  };

  const sidebarControls = (
    <CoworkSidebarControls
      viewMode={viewMode}
      onViewModeChange={setViewMode}
      groupMode={groupMode}
      onGroupModeChange={setGroupMode}
      hiddenPathCount={hiddenPaths.length}
      showHiddenPaths={showHiddenPaths}
      onShowHiddenPathsChange={setShowHiddenPaths}
    />
  );

  const filesColumn = (() => {
    if (pathSegments.length === 0) {
      if (projectScope) {
        return (
          <EmptyState
            icon="Folder"
            title="Nenhuma pasta vinculada ao projeto"
            description="Escolha uma pasta local para organizar, comparar e editar os arquivos do projeto."
            density="fill"
            role="status"
            actions={[{ label: 'Escolher pasta', variant: 'primary', onClick: () => setFolderBrowserOpen(true) }]}
          />
        );
      }
      return (
        <EmptyState
          icon="Folder"
          title="Escolha uma origem para organizar"
          description="Use Favoritos para abrir uma pasta. Depois selecione arquivos para comparar, favoritar, pré-visualizar ou enviar contexto ao chat."
          density="fill"
          role="status"
        />
      );
    }
    if (folderEntries.isLoading) {
      return (
        <EmptyState
          icon="Refresh"
          title="Carregando pasta"
          description="Lendo arquivos, pastas e estado Git para montar a visualização do Cowork."
          density="fill"
          role="status"
        />
      );
    }
    if (folderEntries.isError) {
      return (
        <EmptyState
          icon="Folder"
          title="Não foi possível abrir esta pasta"
          description={`${fullPath}: ${folderEntries.error?.message ?? 'erro desconhecido'}`}
          tone="error"
          density="fill"
          role="alert"
        />
      );
    }
    if (!folderEntries.data) return null;

    return (
      <>
        <FileGrid
          buckets={buckets}
          selectedPath={selectedPath}
          favoritePaths={visibleFavoritePaths}
          iconForFile={iconForFile}
          resolvedIconForFile={resolvedIconForFile}
          gitStatusForFile={gitStatusForFile}
          onSelect={(path) => {
            setSelectedPath(path);
          }}
          onOpen={(path) => {
            const entry = allFiles.find((f) => f.path === path);
            if (entry) openFileEntry(entry);
          }}
          onFileContextMenu={openFileMenu}
        />

        {duplicateCandidate && selectedFile && (
          <div style={{ marginTop: 16, textAlign: 'center' }}>
            <button type="button" className="lk-btn lk-accent lk-sm" onClick={() => setDiffPair({ a: selectedFile.path, b: duplicateCandidate.path })}>
              Ver diff com {duplicateCandidate.name}
            </button>
          </div>
        )}
      </>
    );
  })();

  return (
    <div className="lk-cowork-root" style={rootStyle}>
      {folderBrowserOpen && <FolderBrowser onSelect={handleSelectProject} onCancel={() => setFolderBrowserOpen(false)} />}
      <PlacesRail
        activePathSegments={pathSegments}
        onNavigate={navigate}
        favorites={projectFavorites}
        favoriteIconFor={iconForFavorite}
        favoriteResolvedIconFor={resolvedIconForFavorite}
        headerAccessory={sidebarControls}
        onFavoriteContextMenu={openFavoriteMenu}
      />

      <main
        className="lk-cowork-main"
        style={mainColumnStyle}
        aria-label={projectScope ? `Cowork do projeto ${projectScope.project.name}` : 'Arquivos do Cowork'}
      >
        {!projectScope && <GlobalWorkspaceNotice surface="cowork" />}
        {projectScope && (
          <InlineStatus compact role="note" style={{ flexShrink: 0, borderBottom: '1px solid var(--lk-border)' }}>
            Pasta local neste dispositivo; conversas e memórias pertencem ao projeto {projectScope.project.name}.
          </InlineStatus>
        )}
        <h1 className="lk-sr-only">{projectScope ? `Cowork · ${projectScope.project.name}` : 'Cowork'}</h1>
        <CoworkHeader
          pathSegments={displayPathSegments}
          onNavigate={handleNavigate}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          canGoBack={historyIdx > 0}
          canGoForward={historyIdx < history.length - 1}
          onGoBack={goBack}
          onGoForward={goForward}
          canReload={pathSegments.length > 0}
          isReloading={folderEntries.isFetching}
          onReload={reloadFolder}
        />

        <div className="lk-cowork-body" style={bodyStyle}>
          <div className="lk-cowork-grid" style={gridColumnStyle}>
            {viewMode === 'grid' && filesColumn}
            {viewMode === 'list' && pathSegments.length === 0 && filesColumn}
            {viewMode === 'list' && pathSegments.length > 0 && (
              <FileList
                files={filteredFiles}
                buckets={buckets}
                selectedPath={selectedPath}
                favoritePaths={visibleFavoritePaths}
                iconForFile={iconForFile}
                resolvedIconForFile={resolvedIconForFile}
                gitStatusForFile={gitStatusForFile}
                onSelect={(file) => setSelectedPath(file.path)}
                onOpenDirectory={(file) => {
                  if (file.isDirectory) navigate(coworkPathToSegments(file.path));
                }}
                onOpenFile={(file) => setPreviewFile(file)}
                onFileContextMenu={openFileMenu}
              />
            )}
          </div>
        </div>
      </main>

      {chatOpen ? (
        <CoworkChatPanel
          fileCandidates={chatFileCandidates}
          currentPath={fullPath}
          onClose={() => setChatOpen(false)}
          onActionSettled={reloadFolder}
          projectScope={projectScope}
          initialConversationId={harnessConversationId}
        />
      ) : (
        <CoworkChatCollapsedRail onOpen={() => setChatOpen(true)} />
      )}

      {contextMenu?.kind === 'file' && (
        <WorkspaceFileContextMenu
          label={`Ações de ${contextMenu.file.name}`}
          x={contextMenu.x}
          y={contextMenu.y}
          actions={coworkFileMenuActions({
            file: contextMenu.file,
            favorite: contextMenu.file.isDirectory && isFavoriteFile(contextMenu.file),
            hidden: isCoworkPathHidden(contextMenu.file.path, hiddenPathSet),
            relativePath: workspaceRelativePath(fullPath, contextMenu.file.path),
            fileActions,
            onToggleFavorite: () => toggleFavorite(contextMenu.file),
            onHide: () => hideFile(contextMenu.file),
            onUnhide: () => unhideFile(contextMenu.file),
          })}
          onClose={() => setContextMenu(null)}
        />
      )}

      {contextMenu?.kind === 'favorite' && (
        <FavoriteContextMenu favorite={contextMenu.favorite} x={contextMenu.x} y={contextMenu.y} onRemove={() => removeFavorite(contextMenu.favorite)} />
      )}

      {diffPair && <DiffPreview pathA={diffPair.a} pathB={diffPair.b} onClose={() => setDiffPair(null)} />}
      {previewFile && <FilePreview file={previewFile} onClose={() => setPreviewFile(null)} />}
    </div>
  );
}

type CoworkContextMenuState =
  | { kind: 'file'; file: EnrichedFile; x: number; y: number }
  | { kind: 'favorite'; favorite: CoworkFolderFavorite; x: number; y: number };

interface CoworkFileMenuOptions {
  file: EnrichedFile;
  favorite: boolean;
  hidden: boolean;
  relativePath: string;
  fileActions: ReturnType<typeof useWorkspaceFileActions>;
  onToggleFavorite: () => void;
  onHide: () => void;
  onUnhide: () => void;
}

function coworkFileMenuActions({
  file,
  favorite,
  hidden,
  relativePath,
  fileActions,
  onToggleFavorite,
  onHide,
  onUnhide,
}: CoworkFileMenuOptions): WorkspaceFileContextMenuAction[] {
  const actions: WorkspaceFileContextMenuAction[] = [];
  if (file.isDirectory) {
    actions.push(
      { id: 'new-file', label: 'Novo arquivo', icon: 'File', onSelect: () => void fileActions.createFile(file) },
      { id: 'new-folder', label: 'Nova pasta', icon: 'Folder', onSelect: () => void fileActions.createFolder(file) },
    );
  }
  actions.push(
    { id: 'rename', label: 'Renomear', icon: 'File', separatorBefore: actions.length > 0, onSelect: () => void fileActions.rename(file) },
    { id: 'duplicate', label: 'Duplicar', icon: 'Copy', onSelect: () => void fileActions.duplicate(file) },
    {
      id: hidden ? 'unhide' : 'hide',
      label: hidden ? 'Mostrar no explorer' : 'Ocultar do explorer',
      icon: hidden ? 'Eye' : 'EyeOff',
      onSelect: hidden ? onUnhide : onHide,
    },
  );
  if (file.isDirectory) {
    actions.push({
      id: 'favorite',
      label: favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos',
      icon: favorite ? 'StarF' : 'Star',
      onSelect: onToggleFavorite,
    });
  }
  actions.push(
    { id: 'copy-path', label: 'Copiar caminho', icon: 'Copy', separatorBefore: true, onSelect: () => void fileActions.copyPath(file.path) },
    {
      id: 'copy-relative-path',
      label: 'Copiar caminho relativo',
      icon: 'Copy',
      disabled: !relativePath,
      onSelect: () => void fileActions.copyPath(relativePath),
    },
    { id: 'delete', label: 'Excluir', icon: 'Trash', danger: true, separatorBefore: true, onSelect: () => void fileActions.deleteEntry(file) },
  );
  return actions;
}

interface CoworkSidebarControlsProps {
  viewMode: CoworkViewMode;
  onViewModeChange: (mode: CoworkViewMode) => void;
  groupMode: CoworkGroupMode;
  onGroupModeChange: (mode: CoworkGroupMode) => void;
  hiddenPathCount: number;
  showHiddenPaths: boolean;
  onShowHiddenPathsChange: (show: boolean) => void;
}

const sidebarControlGroupStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: 4,
};

const viewToggleGroupStyle: CSSProperties = {
  display: 'flex',
  gap: 1,
  background: 'var(--lk-bg-2)',
  padding: 1,
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
};

const collapsedChatRailStyle: CSSProperties = {
  width: 48,
  flexShrink: 0,
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  background: 'var(--lk-panel)',
  borderLeft: '1px solid var(--lk-border)',
};

const collapsedChatHeaderStyle: CSSProperties = {
  minHeight: 52,
  display: 'grid',
  placeItems: 'center',
  borderBottom: '1px solid var(--lk-border)',
  boxSizing: 'border-box',
};

function CoworkChatCollapsedRail({ onOpen }: { onOpen: () => void }) {
  return (
    <aside className="lk-cowork-chat-panel" style={collapsedChatRailStyle} aria-label="Chat Cowork recolhido">
      <div style={collapsedChatHeaderStyle}>
        <button type="button" className="lk-btn lk-default lk-sm lk-icon" onClick={onOpen} aria-label="Mostrar chat lateral" title="Mostrar chat">
          <Icon name="PanelRightOpen" size="sm" />
        </button>
      </div>
    </aside>
  );
}

function CoworkSidebarControls({
  viewMode,
  onViewModeChange,
  groupMode,
  onGroupModeChange,
  hiddenPathCount,
  showHiddenPaths,
  onShowHiddenPathsChange,
}: CoworkSidebarControlsProps) {
  return (
    <div style={sidebarControlGroupStyle}>
      <div style={viewToggleGroupStyle}>
        <button
          type="button"
          onClick={() => onViewModeChange('grid')}
          className="lk-btn lk-ghost lk-sm lk-icon"
          style={{ background: viewMode === 'grid' ? 'var(--lk-panel)' : 'transparent' }}
          aria-pressed={viewMode === 'grid'}
          aria-label="Visualização em grade"
          title="Grade"
        >
          <Icon name="Grid" size="sm" />
        </button>
        <button
          type="button"
          onClick={() => onViewModeChange('list')}
          className="lk-btn lk-ghost lk-sm lk-icon"
          style={{ background: viewMode === 'list' ? 'var(--lk-panel)' : 'transparent' }}
          aria-pressed={viewMode === 'list'}
          aria-label="Visualização em lista"
          title="Lista"
        >
          <Icon name="List" size="sm" />
        </button>
      </div>
      <GroupToggleButton value={groupMode} onChange={onGroupModeChange} compact />
      {hiddenPathCount > 0 && (
        <button
          type="button"
          onClick={() => onShowHiddenPathsChange(!showHiddenPaths)}
          className="lk-btn lk-ghost lk-sm lk-icon"
          aria-pressed={showHiddenPaths}
          aria-label={showHiddenPaths ? 'Ocultar itens ocultos' : 'Mostrar itens ocultos'}
          title={showHiddenPaths ? 'Ocultar itens ocultos' : 'Mostrar itens ocultos'}
        >
          <Icon name={showHiddenPaths ? 'Eye' : 'EyeOff'} size="sm" />
        </button>
      )}
    </div>
  );
}

interface FavoriteContextMenuProps {
  favorite: CoworkFolderFavorite;
  x: number;
  y: number;
  onRemove: () => void;
}

function FavoriteContextMenu({ favorite, x, y, onRemove }: FavoriteContextMenuProps) {
  const locked = isLockedCoworkFavorite(favorite);
  return (
    <div
      role="menu"
      aria-label="Ações do favorito"
      style={{
        position: 'fixed',
        top: y,
        left: x,
        zIndex: 80,
        minWidth: 190,
        padding: 6,
        borderRadius: 8,
        border: '1px solid var(--lk-border)',
        background: 'var(--lk-panel)',
        boxShadow: 'var(--lk-sh-3, 0 6px 24px rgba(0,0,0,.18))',
      }}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        role="menuitem"
        disabled={locked}
        onClick={onRemove}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '7px 8px',
          border: 0,
          borderRadius: 6,
          background: 'transparent',
          color: locked ? 'var(--lk-fg-4)' : 'var(--lk-fg-2)',
          cursor: locked ? 'default' : 'pointer',
          fontFamily: 'inherit',
          fontSize: 12,
          textAlign: 'left',
        }}
      >
        <Icon name={locked ? 'Lock' : 'Trash'} size="sm" style={{ color: locked ? 'var(--lk-fg-4)' : 'var(--lk-fg-3)' }} />
        {locked ? 'Raiz fixa' : 'Remover dos favoritos'}
      </button>
    </div>
  );
}

/** Strip the ` (N)` duplicate-filename suffix (e.g. "contrato (1).docx" → "contrato.docx"). */
function nameWithoutDuplicateMarker(name: string): string {
  return name.replace(/\s\(\d+\)(?=\.[^.]+$|$)/, '');
}
