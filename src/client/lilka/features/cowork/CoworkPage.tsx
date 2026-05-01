import { type CSSProperties, type MouseEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { type FileSystemIconTarget, useFileSystemIconResolver, useResolvedFileSystemIcons } from '@/client/lilka/features/appearance/hooks';
import { trpc } from '@/client/lilka/service';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';
import { CoworkChatPanel } from './components/CoworkChatPanel';
import { type CoworkGroupMode, CoworkHeader, type CoworkViewMode, DEFAULT_GROUP_MODE } from './components/CoworkHeader';
import { DiffPreview } from './components/DiffPreview';
import { FileGrid, type FileGridBucket } from './components/FileGrid';
import { FileList } from './components/FileList/FileList';
import { PlacesRail } from './components/PlacesRail';
import { type CoworkFolderFavorite, readStoredCoworkFolderFavorites, writeStoredCoworkFolderFavorites } from './coworkPreferences';
import { applySmartFolder, normalizeSmartKind, type SmartFolderKind, smartFolderEmptyMessage } from './smartFilter';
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
 * Boot: starts without opening a folder. The user explicitly picks a place
 * from the rail before Cowork asks the backend to list files.
 */
export function CoworkPage() {
  const [pathSegments, setPathSegments] = useState<string[]>([]);
  const [history, setHistory] = useState<string[][]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<CoworkViewMode>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [chatOpen, setChatOpen] = useState(true);
  const [diffPair, setDiffPair] = useState<{ a: string; b: string } | null>(null);
  const [groupMode, setGroupMode] = useState<CoworkGroupMode>(DEFAULT_GROUP_MODE);
  const [activeSmartFolder, setActiveSmartFolder] = useState<SmartFolderKind | null>(null);
  const [favorites, setFavorites] = useState<CoworkFolderFavorite[]>(readStoredCoworkFolderFavorites);
  const [folderMenu, setFolderMenu] = useState<{ file: EnrichedFile; x: number; y: number } | null>(null);
  const fileIconFor = useFileSystemIconResolver('cowork');

  const fullPath = pathSegments.join('/');

  const enriched = trpc.coworkRouter.listFolderEnriched.useQuery({ path: fullPath, classify: false }, { retry: false, enabled: pathSegments.length > 0 });
  const smartFolders = trpc.coworkRouter.smartFolders.useQuery();

  useEffect(() => {
    writeStoredCoworkFolderFavorites(favorites);
  }, [favorites]);

  useEffect(() => {
    if (!folderMenu) return;
    const onDocClick = () => setFolderMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFolderMenu(null);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [folderMenu]);

  // History navigation — purely client-side. Pushes segments on navigate.
  const navigate = (next: string[]) => {
    // Any explicit folder navigation resets the virtual smart-folder view;
    // the user is leaving the derived query behind.
    setActiveSmartFolder(null);
    // Dedup against current entry; no-op prevents historyIdx from drifting past history.length.
    const current = history[historyIdx];
    if (current && current.join('/') === next.join('/')) {
      setPathSegments(next);
      setSelectedPath(null);
      return;
    }
    setPathSegments(next);
    setSelectedPath(null);
    setHistory((prev) => [...prev.slice(0, historyIdx + 1), next]);
    setHistoryIdx((i) => i + 1);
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

  // Derived view data. The pipeline is:
  //  raw → smart folder view → search box → selected grouping
  // Smart folders reset selection when toggled.
  const allFiles = enriched.data?.files ?? [];
  const smartFiltered = useMemo(() => (activeSmartFolder ? applySmartFolder(activeSmartFolder, allFiles) : allFiles), [activeSmartFolder, allFiles]);
  const filteredFiles = useMemo(() => filterBySearch(smartFiltered, searchQuery), [smartFiltered, searchQuery]);
  const buckets = useMemo(() => bucketFilesByMode(filteredFiles, groupMode, Date.now()), [filteredFiles, groupMode]);
  const favoritePaths = useMemo(() => new Set(favorites.map((favorite) => favorite.segments.join('/'))), [favorites]);
  const iconTargets = useMemo<FileSystemIconTarget[]>(
    () =>
      filteredFiles.map((file) => ({
        key: file.path,
        name: file.name,
        isDirectory: file.isDirectory,
        path: file.path,
      })),
    [filteredFiles],
  );
  const resolvedIcons = useResolvedFileSystemIcons('cowork', iconTargets);
  const iconForFile = useCallback((file: EnrichedFile): IconName => fileIconFor(file.name, file.isDirectory), [fileIconFor]);
  const resolvedIconForFile = useCallback((file: EnrichedFile): ResolvedIcon | undefined => resolvedIcons.get(file.path), [resolvedIcons]);
  const iconForFavorite = useCallback((favorite: CoworkFolderFavorite): IconName => fileIconFor(favorite.name, true), [fileIconFor]);

  const selectedFile = useMemo(
    () => (selectedPath ? (enriched.data?.files.find((f) => f.path === selectedPath) ?? null) : null),
    [enriched.data?.files, selectedPath],
  );

  // Candidate duplicate for the selected file: another same-size file with a
  // matching duplicate suffix in the current listing.
  const duplicateCandidate = useMemo(() => {
    if (!selectedFile || selectedFile.isDirectory) return null;
    return (
      enriched.data?.files.find(
        (f) =>
          !f.isDirectory &&
          f.path !== selectedFile.path &&
          f.size === selectedFile.size &&
          nameWithoutDuplicateMarker(f.name) === nameWithoutDuplicateMarker(selectedFile.name),
      ) ?? null
    );
  }, [enriched.data?.files, selectedFile]);

  // Smart folder selection: toggle the kind, reset selection, keep the base
  // listing intact. Clicking the same entry twice deactivates it.
  const handleSmartFolderSelect = (rawKind: string) => {
    const normalized = normalizeSmartKind(rawKind);
    if (!normalized) return;
    setActiveSmartFolder((current) => (current === normalized ? null : normalized));
    setSelectedPath(null);
  };

  const favoriteForFile = (file: EnrichedFile): CoworkFolderFavorite => ({
    name: file.name,
    icon: 'Folder',
    segments: [...pathSegments, file.name],
  });

  const isFavoriteFile = (file: EnrichedFile): boolean => favoritePaths.has(favoriteForFile(file).segments.join('/'));
  const visibleFavoritePaths = new Set(filteredFiles.filter((file) => file.isDirectory && isFavoriteFile(file)).map((file) => file.path));

  const toggleFavorite = (file: EnrichedFile) => {
    const favorite = favoriteForFile(file);
    const key = favorite.segments.join('/');
    setFavorites((current) =>
      current.some((item) => item.segments.join('/') === key) ? current.filter((item) => item.segments.join('/') !== key) : [...current, favorite],
    );
    setFolderMenu(null);
  };

  const openFolderMenu = (file: EnrichedFile, event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    setSelectedPath(file.path);
    setFolderMenu({ file, x: event.clientX, y: event.clientY });
  };

  const filesColumn = (() => {
    if (pathSegments.length === 0) {
      return (
        <div
          style={{
            maxWidth: 460,
            width: 'min(460px, 100%)',
            margin: '56px auto',
            padding: 24,
            boxSizing: 'border-box',
            textAlign: 'center',
            color: 'var(--lk-fg-3)',
            fontSize: 12.5,
            lineHeight: 1.55,
          }}
        >
          <div style={{ display: 'inline-flex', color: 'var(--lk-accent)', marginBottom: 10 }}>
            <Icon name="Folder" size="lg" />
          </div>
          <div style={{ color: 'var(--lk-fg)', fontSize: 15, fontWeight: 600, marginBottom: 6 }}>Escolha uma origem para organizar</div>
          <div>
            Use Locais, Favoritos ou Pastas inteligentes para abrir uma pasta. Depois selecione arquivos para comparar, favoritar ou enviar contexto ao chat.
          </div>
        </div>
      );
    }
    if (enriched.isLoading) {
      return <div style={{ padding: 32, textAlign: 'center', color: 'var(--lk-fg-3)', fontSize: 12 }}>Carregando pasta…</div>;
    }
    if (enriched.isError) {
      return (
        <div role="alert" style={{ padding: 24, textAlign: 'center', color: 'var(--lk-fg-3)', fontSize: 12.5 }}>
          Não foi possível abrir <code>{fullPath}</code>: {enriched.error?.message ?? 'erro desconhecido'}
        </div>
      );
    }
    if (!enriched.data) return null;

    const showEmptySmartFolder = activeSmartFolder && buckets.length === 0 && !searchQuery;

    return (
      <>
        {activeSmartFolder && (
          <SmartFolderBanner
            kind={activeSmartFolder}
            count={filteredFiles.length}
            onClear={() => {
              setActiveSmartFolder(null);
              setSelectedPath(null);
            }}
          />
        )}

        {showEmptySmartFolder ? (
          <div style={{ padding: 32, textAlign: 'center', color: 'var(--lk-fg-3)', fontSize: 12.5 }}>{smartFolderEmptyMessage(activeSmartFolder)}</div>
        ) : (
          <FileGrid
            buckets={buckets}
            selectedPath={selectedPath}
            favoritePaths={visibleFavoritePaths}
            iconForFile={iconForFile}
            resolvedIconForFile={resolvedIconForFile}
            onSelect={(path) => {
              // Single click selects (so the chat panel context chip and
              // the duplicate-diff affordance update). Folders are opened
              // on double-click below — matches Finder/Explorer muscle
              // memory.
              setSelectedPath(path);
            }}
            onOpen={(path) => {
              const entry = enriched.data?.files.find((f) => f.path === path);
              if (entry?.isDirectory) navigate([...pathSegments, entry.name]);
            }}
            onFolderContextMenu={openFolderMenu}
          />
        )}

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
      <PlacesRail
        smartFolders={smartFolders.data?.folders ?? []}
        activePathSegments={pathSegments}
        onNavigate={navigate}
        favorites={favorites}
        favoriteIconFor={iconForFavorite}
        onSmartFolderSelect={handleSmartFolderSelect}
        activeSmartFolderKind={activeSmartFolder}
      />

      <div className="lk-cowork-main" style={mainColumnStyle}>
        <CoworkHeader
          pathSegments={pathSegments}
          onNavigate={navigate}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          chatOpen={chatOpen}
          onToggleChat={() => setChatOpen((o) => !o)}
          canGoBack={historyIdx > 0}
          canGoForward={historyIdx < history.length - 1}
          onGoBack={goBack}
          onGoForward={goForward}
          groupMode={groupMode}
          onGroupModeChange={setGroupMode}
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
                onSelect={(file) => setSelectedPath(file.path)}
                onOpenDirectory={(file) => {
                  if (file.isDirectory) navigate([...pathSegments, file.name]);
                }}
                onFolderContextMenu={openFolderMenu}
              />
            )}
          </div>
        </div>
      </div>

      {chatOpen && (
        <CoworkChatPanel selectedFilePath={selectedFile?.path ?? null} selectedFileName={selectedFile?.name ?? null} onClose={() => setChatOpen(false)} />
      )}

      {folderMenu && (
        <FolderContextMenu
          favorite={isFavoriteFile(folderMenu.file)}
          x={folderMenu.x}
          y={folderMenu.y}
          onToggleFavorite={() => toggleFavorite(folderMenu.file)}
        />
      )}

      {diffPair && <DiffPreview pathA={diffPair.a} pathB={diffPair.b} onClose={() => setDiffPair(null)} />}
    </div>
  );
}

interface FolderContextMenuProps {
  favorite: boolean;
  x: number;
  y: number;
  onToggleFavorite: () => void;
}

function FolderContextMenu({ favorite, x, y, onToggleFavorite }: FolderContextMenuProps) {
  return (
    <div
      role="menu"
      aria-label="Ações da pasta"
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
        onClick={onToggleFavorite}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '7px 8px',
          border: 0,
          borderRadius: 6,
          background: 'transparent',
          color: 'var(--lk-fg-2)',
          cursor: 'pointer',
          fontFamily: 'inherit',
          fontSize: 12,
          textAlign: 'left',
        }}
      >
        <span style={{ display: 'inline-flex', color: favorite ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }}>
          <Icon name={favorite ? 'StarF' : 'Star'} size="sm" fill={favorite ? 'currentColor' : 'none'} />
        </span>
        {favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
      </button>
    </div>
  );
}

const SMART_FOLDER_LABEL: Record<SmartFolderKind, string> = {
  'to-organize': 'Para organizar',
  duplicates: 'Duplicados',
  screenshots: 'Screenshots',
  receipts: 'Recibos',
};

interface SmartFolderBannerProps {
  kind: SmartFolderKind;
  count: number;
  onClear: () => void;
}

/**
 * SmartFolderBanner — thin header shown above the grid whenever a smart
 * folder filter is active. Makes the virtual view explicit and gives the
 * user a single click to return to the flat listing.
 */
function SmartFolderBanner({ kind, count, onClear }: SmartFolderBannerProps) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: 10,
        marginBottom: 16,
        background: 'var(--lk-bg-2)',
        border: '1px solid var(--lk-border)',
        borderRadius: 8,
      }}
      role="status"
    >
      <div style={{ flex: 1, fontSize: 12, color: 'var(--lk-fg-2)' }}>
        Exibindo <strong style={{ color: 'var(--lk-fg)' }}>{SMART_FOLDER_LABEL[kind]}</strong> · {count} item{count === 1 ? '' : 's'}
      </div>
      <button type="button" className="lk-btn lk-ghost lk-sm" onClick={onClear}>
        Limpar
      </button>
    </div>
  );
}

/** Strip the ` (N)` duplicate-filename suffix (e.g. "contrato (1).docx" → "contrato.docx"). */
function nameWithoutDuplicateMarker(name: string): string {
  return name.replace(/\s\(\d+\)(?=\.[^.]+$|$)/, '');
}
