import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { trpc } from '@/client/lilka/service';
import { CoworkChatPanel } from './components/CoworkChatPanel';
import { CoworkHeader, type CoworkViewMode } from './components/CoworkHeader';
import { DiffPreview } from './components/DiffPreview';
import { FileGrid, type FileGridBucket } from './components/FileGrid';
import { PlacesRail } from './components/PlacesRail';
import { ScoutBanner } from './components/ScoutBanner';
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

const DEFAULT_PATH: string[] = ['~', 'Downloads'];
const FALLBACK_PATH: string[] = ['~'];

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

/** Case-insensitive name filter used by the header search input. */
function filterBySearch(files: EnrichedFile[], query: string): EnrichedFile[] {
  const q = query.trim().toLowerCase();
  if (!q) return files;
  return files.filter((f) => f.name.toLowerCase().includes(q));
}

/**
 * CoworkPage — `/cowork` route: Finder-like browser over the user's home
 * directory with Scout-driven classification, a left "Places" rail and a
 * right-side IA chat panel. The layout is:
 *
 *   ┌ CoworkHeader ───────────────────────────────┐
 *   │ ┌ PlacesRail ─┐ ┌ Grid ──────────┐ ┌ Chat ┐ │
 *   │ │             │ │ ScoutBanner    │ │      │ │
 *   │ │             │ │ Hoje / Ontem…  │ │      │ │
 *   └─┴─────────────┴─┴────────────────┴─┴──────┴─┘
 *
 * Boot: tries `~/Downloads`. If that errors (e.g. the folder doesn't exist
 * on this machine), falls back to `~` so the user always lands on a valid
 * listing. See the `useEffect` below.
 */
export function CoworkPage() {
  const [pathSegments, setPathSegments] = useState<string[]>(DEFAULT_PATH);
  const [history, setHistory] = useState<string[][]>([DEFAULT_PATH]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<CoworkViewMode>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [chatOpen, setChatOpen] = useState(true);
  const [diffPair, setDiffPair] = useState<{ a: string; b: string } | null>(null);
  const [didBootFallback, setDidBootFallback] = useState(false);

  const fullPath = pathSegments.join('/');

  const enriched = trpc.coworkRouter.listFolderEnriched.useQuery({ path: fullPath, classify: true }, { retry: false, enabled: pathSegments.length > 0 });
  const smartFolders = trpc.coworkRouter.smartFolders.useQuery();

  // Boot fallback: if the default `~/Downloads` errors (missing on this
  // machine), reroute to `~` once. The flag prevents a retry storm if `~`
  // also fails for some reason.
  useEffect(() => {
    if (!didBootFallback && enriched.isError && pathSegments.join('/') === DEFAULT_PATH.join('/')) {
      setDidBootFallback(true);
      setPathSegments(FALLBACK_PATH);
      setHistory([FALLBACK_PATH]);
      setHistoryIdx(0);
    }
  }, [didBootFallback, enriched.isError, pathSegments]);

  // History navigation — purely client-side. Pushes segments on navigate.
  const navigate = (next: string[]) => {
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

  // Derived view data.
  const filteredFiles = useMemo(() => filterBySearch(enriched.data?.files ?? [], searchQuery), [enriched.data?.files, searchQuery]);
  const buckets = useMemo(() => bucketFiles(filteredFiles, Date.now()), [filteredFiles]);

  const selectedFile = useMemo(
    () => (selectedPath ? (enriched.data?.files.find((f) => f.path === selectedPath) ?? null) : null),
    [enriched.data?.files, selectedPath],
  );

  // Candidate duplicate for the selected file: another file in the same
  // listing whose classification suggestion is flagged as "Duplicado". Keeps
  // the DiffPreview trigger out of the FileTile API.
  const duplicateCandidate = useMemo(() => {
    if (!selectedFile || selectedFile.isDirectory) return null;
    const hint = selectedFile.classification?.suggested?.toLowerCase() ?? '';
    if (!hint.includes('duplic')) return null;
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

  return (
    <div style={rootStyle}>
      <div style={mainColumnStyle}>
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
        />

        <div style={bodyStyle}>
          <PlacesRail smartFolders={smartFolders.data?.folders ?? []} activePathSegments={pathSegments} onNavigate={navigate} />

          <div style={gridColumnStyle}>
            {enriched.isLoading && <div style={{ padding: 32, textAlign: 'center', color: 'var(--lk-fg-3)', fontSize: 12 }}>Carregando pasta…</div>}
            {enriched.isError && !enriched.isLoading && (
              <div role="alert" style={{ padding: 24, textAlign: 'center', color: 'var(--lk-fg-3)', fontSize: 12.5 }}>
                Não foi possível abrir <code>{fullPath}</code>: {enriched.error?.message ?? 'erro desconhecido'}
              </div>
            )}

            {!enriched.isError && !enriched.isLoading && enriched.data && (
              <>
                {enriched.data.smartHint && <ScoutBanner hint={enriched.data.smartHint} />}

                {viewMode === 'grid' ? (
                  <FileGrid
                    buckets={buckets}
                    selectedPath={selectedPath}
                    onSelect={(path) => {
                      // If the clicked entry is a directory, navigate into
                      // it (append its name as a new segment). Otherwise
                      // just select it so the chat panel's context chip
                      // updates.
                      const entry = enriched.data?.files.find((f) => f.path === path);
                      if (entry?.isDirectory) navigate([...pathSegments, entry.name]);
                      else setSelectedPath(path);
                    }}
                  />
                ) : (
                  <ListModeStub />
                )}

                {duplicateCandidate && selectedFile && (
                  <div style={{ marginTop: 16, textAlign: 'center' }}>
                    <button type="button" className="lk-btn lk-accent lk-sm" onClick={() => setDiffPair({ a: selectedFile.path, b: duplicateCandidate.path })}>
                      Ver diff com {duplicateCandidate.name}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {chatOpen && (
        <CoworkChatPanel selectedFilePath={selectedFile?.path ?? null} selectedFileName={selectedFile?.name ?? null} onClose={() => setChatOpen(false)} />
      )}

      {diffPair && <DiffPreview pathA={diffPair.a} pathB={diffPair.b} onClose={() => setDiffPair(null)} />}
    </div>
  );
}

/**
 * List-mode placeholder. Full table view is out of scope for this round; we
 * keep the toggle in the header wired so the affordance is discoverable.
 */
function ListModeStub() {
  return (
    <div style={{ padding: 32, textAlign: 'center', color: 'var(--lk-fg-3)', fontSize: 12.5 }}>
      Modo lista em breve. Use o modo grade para ver as miniaturas e as sugestões do Scout.
    </div>
  );
}

/** Strip the ` (N)` duplicate-filename suffix (e.g. "contrato (1).docx" → "contrato.docx"). */
function nameWithoutDuplicateMarker(name: string): string {
  return name.replace(/\s\(\d+\)(?=\.[^.]+$|$)/, '');
}
