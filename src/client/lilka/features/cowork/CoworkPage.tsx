import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { trpc } from '@/client/lilka/service';
import { CoworkChatPanel } from './components/CoworkChatPanel';
import { type CoworkFilterState, CoworkHeader, type CoworkViewMode, DEFAULT_FILTER, isFilterActive } from './components/CoworkHeader';
import { DiffPreview } from './components/DiffPreview';
import { FileGrid, type FileGridBucket } from './components/FileGrid';
import { FileList } from './components/FileList/FileList';
import { PlacesRail } from './components/PlacesRail';
import { ReviewDrawer } from './components/ReviewDrawer';
import { ScoutBanner } from './components/ScoutBanner';
import { applyGridFilter } from './gridFilter';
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
  const [filter, setFilter] = useState<CoworkFilterState>(DEFAULT_FILTER);
  const [activeSmartFolder, setActiveSmartFolder] = useState<SmartFolderKind | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [banner, setBanner] = useState<{ tone: 'ok' | 'info' | 'warn' | 'err'; message: string } | null>(null);

  const fullPath = pathSegments.join('/');

  const enriched = trpc.coworkRouter.listFolderEnriched.useQuery({ path: fullPath, classify: true }, { retry: false, enabled: pathSegments.length > 0 });
  const smartFolders = trpc.coworkRouter.smartFolders.useQuery();
  const markPathSeenMutation = trpc.coworkRouter.markPathSeen.useMutation();

  // Bump o cursor do Scout 2s depois que o usuário entra numa pasta — dá
  // tempo de listFolderEnriched retornar e o usuário de fato "ver". Sem
  // esse delay, qualquer breadcrumb navigation zeraria o destaque antes
  // de o usuário perceber.
  useEffect(() => {
    if (!fullPath || enriched.isError || enriched.isLoading) return;
    const timer = setTimeout(() => {
      markPathSeenMutation.mutate({ path: fullPath });
    }, 2000);
    return () => clearTimeout(timer);
    // biome-ignore lint/correctness/useExhaustiveDependencies: mutation ref is stable
  }, [fullPath, enriched.isError, enriched.isLoading, markPathSeenMutation.mutate]);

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
  //  raw → smart folder filter → toolbar filter popover → search box → buckets
  // Smart folders reset selection when toggled (below).
  const allFiles = enriched.data?.files ?? [];
  const smartFiltered = useMemo(() => (activeSmartFolder ? applySmartFolder(activeSmartFolder, allFiles) : allFiles), [activeSmartFolder, allFiles]);
  const gridFiltered = useMemo(() => applyGridFilter(smartFiltered, filter), [smartFiltered, filter]);
  const filteredFiles = useMemo(() => filterBySearch(gridFiltered, searchQuery), [gridFiltered, searchQuery]);
  const buckets = useMemo(() => bucketFiles(filteredFiles, Date.now()), [filteredFiles]);

  // Scout suggestions — drives the banner CTAs and the `Revisar` drawer.
  const scoutCandidates = useMemo(() => allFiles.filter((f) => !f.isDirectory && f.classification != null), [allFiles]);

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

  // Smart folder selection: toggle the kind, reset selection, keep the base
  // listing intact. Clicking the same entry twice deactivates it.
  const handleSmartFolderSelect = (rawKind: string) => {
    const normalized = normalizeSmartKind(rawKind);
    if (!normalized) return;
    setActiveSmartFolder((current) => (current === normalized ? null : normalized));
    setSelectedPath(null);
  };

  // `Aplicar tudo` — batch apply every Scout suggestion in the current
  // folder. Dispatches through `coworkRouter.applySuggestions`, which moves
  // each picked file into a sibling folder named after its classification
  // `kind`. Partial failures are surfaced in the banner.
  const applySuggestionsMutation = trpc.coworkRouter.applySuggestions.useMutation();
  const handleApplyAll = async (picks: EnrichedFile[] = scoutCandidates) => {
    if (picks.length === 0) return;
    setIsApplying(true);
    setBanner(null);
    try {
      const payload = picks
        .filter((p): p is EnrichedFile & { classification: { kind: string } } => !p.isDirectory && !!p.classification?.kind)
        .map((p) => ({ path: p.path, kind: p.classification.kind }));
      if (payload.length === 0) {
        setBanner({ tone: 'warn', message: 'Nenhuma sugestão aplicável (faltam classificações com kind).' });
        return;
      }
      const result = await applySuggestionsMutation.mutateAsync({ picks: payload });
      void enriched.refetch();
      const appliedCount = result.applied.length;
      const failedCount = result.failed.length;
      const tone = failedCount === 0 ? 'ok' : appliedCount === 0 ? 'err' : 'warn';
      const suffix = failedCount === 0 ? '' : ` · ${failedCount} com falha`;
      setBanner({
        tone,
        message: `${appliedCount} ${appliedCount === 1 ? 'sugestão aplicada' : 'sugestões aplicadas'}${suffix}.`,
      });
      setReviewOpen(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setBanner({ tone: 'err', message: `Falha ao aplicar sugestões: ${message}` });
    } finally {
      setIsApplying(false);
    }
  };

  const filesColumn = (() => {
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

    const showScoutBanner = !activeSmartFolder && enriched.data.smartHint;
    const showEmptySmartFolder = activeSmartFolder && buckets.length === 0 && !isFilterActive(filter) && !searchQuery;

    return (
      <>
        {activeSmartFolder && (
          <SmartFolderBanner
            kind={activeSmartFolder}
            count={gridFiltered.length}
            onClear={() => {
              setActiveSmartFolder(null);
              setSelectedPath(null);
            }}
          />
        )}

        {showScoutBanner && (
          <ScoutBanner
            hint={enriched.data.smartHint as string}
            suggestionCount={scoutCandidates.length}
            isApplying={isApplying}
            onApplyAll={() => void handleApplyAll()}
            onReview={() => setReviewOpen(true)}
          />
        )}

        {banner && (
          <div
            role="status"
            style={{
              padding: 10,
              marginBottom: 16,
              fontSize: 12,
              borderRadius: 8,
              border: `1px solid var(--lk-accent)`,
              background: 'var(--lk-accent-soft)',
              color: 'var(--lk-accent)',
            }}
          >
            {banner.message}
          </div>
        )}

        {showEmptySmartFolder ? (
          <div style={{ padding: 32, textAlign: 'center', color: 'var(--lk-fg-3)', fontSize: 12.5 }}>{smartFolderEmptyMessage(activeSmartFolder)}</div>
        ) : (
          <FileGrid
            buckets={buckets}
            selectedPath={selectedPath}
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
          filter={filter}
          onFilterChange={setFilter}
        />

        <div style={bodyStyle}>
          <PlacesRail
            smartFolders={smartFolders.data?.folders ?? []}
            activePathSegments={pathSegments}
            onNavigate={navigate}
            onSmartFolderSelect={handleSmartFolderSelect}
            activeSmartFolderKind={activeSmartFolder}
          />

          <div style={gridColumnStyle}>
            {viewMode === 'grid' && filesColumn}
            {viewMode === 'list' && (
              <FileList
                files={filteredFiles}
                selectedPath={selectedPath}
                onSelect={(file) => setSelectedPath(file.path)}
                onOpenDirectory={(file) => {
                  if (file.isDirectory) navigate([...pathSegments, file.name]);
                }}
              />
            )}
          </div>
        </div>
      </div>

      {chatOpen && (
        <CoworkChatPanel selectedFilePath={selectedFile?.path ?? null} selectedFileName={selectedFile?.name ?? null} onClose={() => setChatOpen(false)} />
      )}

      {reviewOpen && (
        <ReviewDrawer
          candidates={scoutCandidates}
          onClose={() => setReviewOpen(false)}
          isApplying={isApplying}
          onApply={(accepted) => void handleApplyAll(accepted)}
        />
      )}

      {diffPair && <DiffPreview pathA={diffPair.a} pathB={diffPair.b} onClose={() => setDiffPair(null)} />}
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
