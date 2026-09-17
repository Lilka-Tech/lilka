import { useEditor } from '@client/lilka/features/code/contexts/EditorContext';
import { useProject } from '@client/lilka/features/code/contexts/ProjectContext';
import {
  DEFAULT_CODE_EXPLORER_HIDDEN_PATTERNS,
  directoryPathForChangedPath,
  type FileNode,
  filterCodeExplorerProtectedNodes,
  findFileNodeByPath,
  isCodeExplorerVisiblePath,
  sortCodeExplorerNodes,
  useFileTree,
} from '@client/lilka/features/code/hooks/useFileTree';
import { type GitStatusEntry, type GitTreeStatus, toRelativePath, useGitStatusDecorations } from '@client/lilka/features/code/hooks/useGitStatusDecorations';
import { type CSSProperties, type DragEvent, type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { FileSystemIconGlyph } from '@/client/lilka/components/molecules/FileSystemIcon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useWorkspacePreferences } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { type FileSystemIconTarget, useFileSystemIconResolver, useResolvedFileSystemIcons } from '@/client/lilka/features/appearance/hooks';
import { RenameDialog } from '@/client/lilka/features/chat/components/RenameDialog';
import { type CodeExplorerTreeMetrics, resolveCodeExplorerTreeMetrics } from '@/client/lilka/features/code/utils/codeExplorerTreeMetrics';
import {
  joinWorkspacePath,
  useWorkspaceFileActions,
  WorkspaceFileContextMenu,
  type WorkspaceFileContextMenuAction,
  WorkspaceGitStatusBadge,
  workspaceRelativePath,
} from '@/client/lilka/features/workspace-files';
import { LILKA_FILE_CONTEXT_MIME } from '@/client/lilka/hooks/useAttachments';
import { t as uiText } from '@/client/lilka/i18n';
import { trpcClient } from '@/client/lilka/service';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';
import { type CodeExplorerGridBreadcrumb, CodeExplorerGridView } from './CodeExplorerGridView';

const asideStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  overflow: 'hidden',
};

const treeBodyStyle: CSSProperties = {
  padding: '4px 6px 8px',
  overflow: 'auto',
  flex: 1,
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 13,
  minWidth: 0,
  minHeight: 0,
};

const TREE_ROW_BASE_PADDING = 4;
const TREE_ROW_INDENT = 12;
const TREE_ROW_MAX_INDENT_DEPTH = 14;
const TREE_FILE_ICON_OFFSET = 14;

interface CodeExplorerProps {
  refreshToken?: number;
  workspaceVersion?: number;
  changedPaths?: string[];
  onFileOpened?: (path: string) => void;
  explorerResetKey?: number;
}

interface CodeGitStatusSnapshot {
  root: string;
  entries: GitStatusEntry[];
  ignoredPaths: string[];
}

type ClientGitStatusResponse = CodeGitStatusSnapshot;

function isSpecsNode(node: FileNode): boolean {
  return node.isDirectory && node.name === '.specs';
}

function isAiSpecFile(node: FileNode): boolean {
  return !node.isDirectory && node.path.includes('/.specs/') && /\.(md|mdx)$/i.test(node.name);
}

function iconColorForStatus(status: GitTreeStatus | null, fallback: string): string {
  if (status?.kind === 'ignored' || status?.kind === 'deleted') return 'var(--lk-fg-4)';
  return fallback;
}

function GitStatusSlot({ status }: { status: GitTreeStatus | null }) {
  if (!status || status.kind === 'ignored') return null;
  return <WorkspaceGitStatusBadge status={status} compact variant="dot" />;
}

const gitStatusTrailingStyle: CSSProperties = {
  marginLeft: 'auto',
  paddingLeft: 6,
  paddingRight: 2,
  flexShrink: 0,
  display: 'inline-flex',
  alignItems: 'center',
  minWidth: 8,
  minHeight: 8,
};

function GitStatusTrailing({ status }: { status: GitTreeStatus | null }) {
  return (
    <span style={gitStatusTrailingStyle}>
      <GitStatusSlot status={status} />
    </span>
  );
}

function collectKnownAbsolutePaths(nodes: FileNode[]): Set<string> {
  const paths = new Set<string>();
  const visit = (node: FileNode) => {
    paths.add(node.path);
    if (node.isDirectory && node.isExpanded) {
      for (const child of node.children ?? []) visit(child);
    }
  };
  for (const node of nodes) visit(node);
  return paths;
}

function startFileDrag(event: DragEvent<HTMLElement>, node: FileNode): void {
  event.dataTransfer.effectAllowed = 'copy';
  event.dataTransfer.setData(LILKA_FILE_CONTEXT_MIME, JSON.stringify({ path: node.path, name: node.name }));
  event.dataTransfer.setData('text/plain', node.path);
}

function treeRowPaddingLeft(depth: number, offset = 0): number {
  return TREE_ROW_BASE_PADDING + Math.min(depth, TREE_ROW_MAX_INDENT_DEPTH) * TREE_ROW_INDENT + offset;
}

interface FileRowProps {
  node: FileNode;
  depth: number;
  activePath: string | null;
  fileIconFor: (name: string, isDirectory: boolean, isExpanded?: boolean) => IconName;
  resolvedIconForPath: (path: string) => ResolvedIcon | undefined;
  statusForPath: (path: string, isDirectory: boolean) => GitTreeStatus | null;
  onOpen: (path: string) => void;
  onOpenInBackground: (path: string) => void;
  onToggle: (path: string) => void;
  onContextMenu: (node: FileNode, event: MouseEvent<HTMLElement>) => void;
  treeMetrics: CodeExplorerTreeMetrics;
}

function FileRow({
  node,
  depth,
  activePath,
  fileIconFor,
  resolvedIconForPath,
  statusForPath,
  onOpen,
  onOpenInBackground,
  onToggle,
  onContextMenu,
  treeMetrics,
}: FileRowProps) {
  const pad = treeRowPaddingLeft(depth);
  const gitStatus = statusForPath(node.path, node.isDirectory);

  if (node.isDirectory) {
    const accent = isSpecsNode(node);
    const children = node.isExpanded ? sortCodeExplorerNodes(node.children ?? []) : [];
    const rowColor = iconColorForStatus(gitStatus, accent ? 'var(--lk-accent)' : 'var(--lk-fg-2)');
    return (
      <>
        <button
          type="button"
          data-keep-drawer-open="true"
          onClick={(e: MouseEvent) => {
            e.preventDefault();
            onToggle(node.path);
          }}
          onContextMenu={(event) => onContextMenu(node, event)}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            padding: `1px 4px 1px ${pad}px`,
            boxSizing: 'border-box',
            border: 0,
            background: 'transparent',
            borderRadius: 4,
            cursor: 'pointer',
            color: rowColor,
            fontFamily: 'inherit',
            fontSize: treeMetrics.fontSize,
            lineHeight: 1.25,
            minHeight: treeMetrics.rowMinHeight,
            minWidth: 0,
          }}
          title={node.name}
          aria-label={uiText('code.folder.3e5c89', {
            value0: node.isExpanded ? uiText('components.collapse.a5691e') : uiText('components.expand.a06da2'),
            value1: node.name,
          })}
          aria-expanded={node.isExpanded}
        >
          <Icon
            name="ChevR"
            size="sm"
            style={{
              width: treeMetrics.chevronSize,
              height: treeMetrics.chevronSize,
              transform: node.isExpanded ? 'rotate(90deg)' : 'none',
              color: 'var(--lk-fg-4)',
              transition: 'transform 0.12s',
            }}
          />
          <FileSystemIconGlyph
            icon={fileIconFor(node.name, true, node.isExpanded ?? false)}
            resolvedIcon={resolvedIconForPath(node.path)}
            isDirectory
            size={treeMetrics.iconSize}
            color={iconColorForStatus(gitStatus, accent ? 'var(--lk-accent)' : 'var(--lk-fg-3)')}
          />
          <span
            style={{
              flex: 1,
              minWidth: 0,
              textAlign: 'left',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {node.name}
          </span>
          <GitStatusTrailing status={gitStatus} />
        </button>
        {children.map((child) => (
          <FileRow
            key={child.path}
            node={child}
            depth={depth + 1}
            activePath={activePath}
            fileIconFor={fileIconFor}
            resolvedIconForPath={resolvedIconForPath}
            statusForPath={statusForPath}
            onOpen={onOpen}
            onOpenInBackground={onOpenInBackground}
            onToggle={onToggle}
            onContextMenu={onContextMenu}
            treeMetrics={treeMetrics}
          />
        ))}
      </>
    );
  }

  const active = activePath === node.path;
  const ai = isAiSpecFile(node);
  const rowColor = gitStatus?.kind === 'deleted' || gitStatus?.kind === 'ignored' ? 'var(--lk-fg-4)' : active ? 'var(--lk-fg)' : 'var(--lk-fg-2)';
  return (
    <button
      type="button"
      onClick={() => onOpen(node.path)}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        event.preventDefault();
        event.stopPropagation();
        onOpenInBackground(node.path);
      }}
      onContextMenu={(event) => onContextMenu(node, event)}
      draggable={gitStatus?.kind !== 'deleted'}
      onDragStart={(event) => startFileDrag(event, node)}
      style={{
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        padding: `1px 4px 1px ${treeRowPaddingLeft(depth, TREE_FILE_ICON_OFFSET)}px`,
        boxSizing: 'border-box',
        border: 0,
        background: active ? 'var(--lk-panel)' : 'transparent',
        borderRadius: 4,
        cursor: 'pointer',
        color: rowColor,
        fontSize: treeMetrics.fontSize,
        lineHeight: 1.25,
        minHeight: treeMetrics.rowMinHeight,
        minWidth: 0,
      }}
      disabled={gitStatus?.kind === 'deleted'}
      title={gitStatus?.kind === 'deleted' ? `${node.name} (${gitStatus.title})` : node.name}
      aria-label={
        gitStatus?.kind === 'deleted' ? uiText('code.deleted.file.96ee0a', { value0: node.name }) : uiText('code.open.file.bb1160', { value0: node.name })
      }
    >
      <FileSystemIconGlyph
        icon={fileIconFor(node.name, false, false)}
        resolvedIcon={resolvedIconForPath(node.path)}
        isDirectory={false}
        size={treeMetrics.iconSize}
        color={iconColorForStatus(gitStatus, ai ? 'var(--lk-accent)' : 'var(--lk-fg-4)')}
      />
      <span
        style={{
          flex: 1,
          minWidth: 0,
          textAlign: 'left',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          textDecoration: gitStatus?.kind === 'deleted' ? 'line-through' : 'none',
        }}
      >
        {node.name}
      </span>
      {ai && <Icon name="Sparkles" size="sm" style={{ color: 'var(--lk-accent)', width: 9, height: 9, flexShrink: 0 }} />}
      <GitStatusTrailing status={gitStatus} />
    </button>
  );
}

function collectGridIconTargets(nodes: FileNode[], gitRoot: string): FileSystemIconTarget[] {
  return nodes.map((node) => ({
    key: node.path,
    name: node.name,
    isDirectory: node.isDirectory,
    path: toRelativePath(gitRoot, node.path),
    isExpanded: false,
  }));
}

function buildGridBreadcrumbs(currentDirectory: string, projectRoot: string): CodeExplorerGridBreadcrumb[] {
  if (!projectRoot) return [];
  if (currentDirectory === projectRoot) {
    const rootName = projectRoot.split('/').filter(Boolean).pop() ?? uiText('components.root.6d3577');
    return [{ name: rootName, path: projectRoot }];
  }

  const relative = workspaceRelativePath(projectRoot, currentDirectory);
  const parts = relative.split('/').filter(Boolean);
  const rootName = projectRoot.split('/').filter(Boolean).pop() ?? uiText('components.root.6d3577');
  const segments: CodeExplorerGridBreadcrumb[] = [{ name: rootName, path: projectRoot }];
  let currentPath = projectRoot;
  for (const part of parts) {
    currentPath = joinWorkspacePath(currentPath, part);
    segments.push({ name: part, path: currentPath });
  }
  return segments;
}

function collectVisibleIconTargets(nodes: FileNode[], gitRoot: string): FileSystemIconTarget[] {
  const targets: FileSystemIconTarget[] = [];
  const visit = (node: FileNode) => {
    const relativePath = toRelativePath(gitRoot, node.path);
    targets.push({
      key: node.path,
      name: node.name,
      isDirectory: node.isDirectory,
      path: relativePath,
      isExpanded: node.isExpanded,
    });
    if (!node.isDirectory || !node.isExpanded) return;
    const children = sortCodeExplorerNodes(node.children ?? []);
    for (const child of children) visit(child);
  };
  for (const node of nodes) visit(node);
  return targets;
}

const CODE_GIT_REFRESH_EVENT = 'lilka:code:refresh-git';

export function CodeExplorer({ refreshToken = 0, workspaceVersion = 0, changedPaths, onFileOpened, explorerResetKey = 0 }: CodeExplorerProps) {
  const { projectRoot, configuredProjectRoot, workspaceBoundaryRoot, projectRootStatus } = useProject();
  const { openFile, openFileInBackground, closeFile, openFiles, activeFilePath, beginWrite } = useEditor();
  const { preferences, updatePreferences } = useWorkspacePreferences();
  const explorerViewMode = preferences.codeExplorerViewMode ?? 'tree';
  const treeMetrics = useMemo(() => resolveCodeExplorerTreeMetrics(preferences.codeExplorerTreeDensity), [preferences.codeExplorerTreeDensity]);
  const [gridDirectory, setGridDirectory] = useState(projectRoot);
  const [pendingHiddenPatterns, setPendingHiddenPatterns] = useState<string[]>([]);
  const [contextMenu, setContextMenu] = useState<{ node: FileNode | null; x: number; y: number } | null>(null);
  const [renameTarget, setRenameTarget] = useState<FileNode | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FileNode | null>(null);
  const [createTarget, setCreateTarget] = useState<{ directory: string; kind: 'file' | 'folder' } | null>(null);
  const codeHiddenFilePatterns = useMemo(
    () => Array.from(new Set([...DEFAULT_CODE_EXPLORER_HIDDEN_PATTERNS, ...(preferences.codeHiddenFilePatterns ?? []), ...pendingHiddenPatterns])),
    [pendingHiddenPatterns, preferences.codeHiddenFilePatterns],
  );
  const visibilityOptions = useMemo(
    () => ({
      hideConfiguredFiles: preferences.codeHideConfiguredFiles,
      hiddenPatterns: codeHiddenFilePatterns,
      rootPath: projectRoot,
    }),
    [codeHiddenFilePatterns, preferences.codeHideConfiguredFiles, projectRoot],
  );
  const {
    tree,
    isLoading: isTreeLoading,
    error: treeError,
    refreshTree,
    refreshPaths,
    toggleDirectory,
  } = useFileTree(projectRoot, visibilityOptions, workspaceBoundaryRoot);
  const lastStatusRefreshTokenRef = useRef(refreshToken);
  const lastTreeRefreshVersionRef = useRef(workspaceVersion);
  const gitStatusRequestRef = useRef(0);
  const gitRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileIconFor = useFileSystemIconResolver('code');
  const [gitStatusSnapshot, setGitStatusSnapshot] = useState<CodeGitStatusSnapshot | null>(null);
  const [gitStatusError, setGitStatusError] = useState<Error | null>(null);
  const includeIgnoredPaths = preferences.codeHideConfiguredFiles;
  const refreshGitStatus = useCallback(async () => {
    if (!projectRoot) {
      setGitStatusSnapshot(null);
      setGitStatusError(null);
      return;
    }
    const requestId = ++gitStatusRequestRef.current;
    try {
      const status = (await trpcClient.gitStatusRouter.queryWorkspaceGitStatus.query({
        cwd: projectRoot,
        includeIgnoredPaths,
      })) as unknown as ClientGitStatusResponse;
      if (requestId !== gitStatusRequestRef.current) return;
      setGitStatusSnapshot({
        root: status.root || projectRoot,
        entries: status.entries,
        ignoredPaths: status.ignoredPaths,
      });
      setGitStatusError(null);
    } catch (err) {
      if (requestId !== gitStatusRequestRef.current) return;
      setGitStatusSnapshot(null);
      setGitStatusError(err instanceof Error ? err : new Error(String(err)));
    }
  }, [includeIgnoredPaths, projectRoot]);
  const scheduleRefreshGitStatus = useCallback(() => {
    if (gitRefreshTimerRef.current) clearTimeout(gitRefreshTimerRef.current);
    gitRefreshTimerRef.current = setTimeout(() => {
      gitRefreshTimerRef.current = null;
      void refreshGitStatus();
    }, 120);
  }, [refreshGitStatus]);
  const gitRoot = gitStatusSnapshot?.root ?? projectRoot;
  const statusEntries = gitStatusSnapshot?.entries ?? [];
  const ignoredPaths = gitStatusSnapshot?.ignoredPaths ?? [];
  const gitVisibilityOptions = useMemo(
    () => ({
      ...visibilityOptions,
      isVisiblePath: (path: string) => isCodeExplorerVisiblePath(path, visibilityOptions),
    }),
    [visibilityOptions],
  );
  const { isGitIgnoredPath, statusForPath: rawStatusForPath } = useGitStatusDecorations(gitRoot, statusEntries, ignoredPaths, gitVisibilityOptions);

  const visibleRootNodesRaw = useMemo(() => sortCodeExplorerNodes(tree), [tree]);
  const visibleRootNodes = useMemo(
    () => filterCodeExplorerProtectedNodes(visibleRootNodesRaw, visibilityOptions, isGitIgnoredPath),
    [isGitIgnoredPath, visibilityOptions, visibleRootNodesRaw],
  );
  const gridItems = useMemo(() => {
    if (!projectRoot) return [];
    if (gridDirectory === projectRoot) return visibleRootNodes;
    const node = findFileNodeByPath(tree, gridDirectory);
    if (!node?.children?.length) return [];
    return filterCodeExplorerProtectedNodes(sortCodeExplorerNodes(node.children), visibilityOptions, isGitIgnoredPath);
  }, [gridDirectory, projectRoot, tree, visibleRootNodes, visibilityOptions, isGitIgnoredPath]);
  const gridBreadcrumbs = useMemo(() => buildGridBreadcrumbs(gridDirectory || projectRoot, projectRoot), [gridDirectory, projectRoot]);
  const knownAbsolutePaths = useMemo(() => {
    const paths = collectKnownAbsolutePaths(visibleRootNodes);
    for (const item of gridItems) paths.add(item.path);
    return paths;
  }, [gridItems, visibleRootNodes]);
  const statusForPath = useCallback(
    (path: string, isDirectory: boolean) => {
      const status = rawStatusForPath(path, isDirectory);
      // After integration with synchronizeCheckout=false the index can briefly disagree
      // with the worktree. If the file is present in the tree, do not treat it as deleted.
      if (!isDirectory && status?.kind === 'deleted' && knownAbsolutePaths.has(path)) return null;
      return status;
    },
    [knownAbsolutePaths, rawStatusForPath],
  );
  const iconTargets = useMemo(
    () => (explorerViewMode === 'grid' ? collectGridIconTargets(gridItems, gitRoot) : collectVisibleIconTargets(visibleRootNodes, gitRoot)),
    [explorerViewMode, gitRoot, gridItems, visibleRootNodes],
  );
  const resolvedIcons = useResolvedFileSystemIcons('code', iconTargets);
  const resolvedIconForPath = useCallback((path: string) => resolvedIcons.get(path), [resolvedIcons]);

  const handleOpenFile = useCallback(
    (path: string) => {
      openFile(path);
      onFileOpened?.(path);
    },
    [onFileOpened, openFile],
  );

  const handleOpenFileInBackground = useCallback(
    (path: string) => {
      openFileInBackground(path);
    },
    [openFileInBackground],
  );

  const handleEnterGridDirectory = useCallback((path: string) => {
    setGridDirectory(path);
  }, []);

  const handleGridGoUp = useCallback(() => {
    if (!projectRoot || gridDirectory === projectRoot) return;
    const parent = directoryPathForChangedPath(gridDirectory);
    setGridDirectory(parent.length >= projectRoot.length ? parent : projectRoot);
  }, [gridDirectory, projectRoot]);

  const handleGridBreadcrumb = useCallback((path: string) => {
    setGridDirectory(path);
  }, []);

  useEffect(() => {
    setGridDirectory(projectRoot);
  }, [projectRoot]);

  const lastExplorerResetKeyRef = useRef(explorerResetKey);
  useEffect(() => {
    if (explorerResetKey === lastExplorerResetKeyRef.current) return;
    lastExplorerResetKeyRef.current = explorerResetKey;
    setGridDirectory(projectRoot);
    void refreshTree();
  }, [explorerResetKey, projectRoot, refreshTree]);

  useEffect(() => {
    if (explorerViewMode !== 'grid' || !gridDirectory || gridDirectory === projectRoot) return;
    const node = findFileNodeByPath(tree, gridDirectory);
    if (node?.isDirectory && !node.isExpanded) void toggleDirectory(gridDirectory);
  }, [explorerViewMode, gridDirectory, projectRoot, toggleDirectory, tree]);

  const fileActions = useWorkspaceFileActions({
    projectRoot: workspaceBoundaryRoot,
    beginWrite,
    onActionSettled: () => {
      setContextMenu(null);
      void refreshTree();
      void refreshGitStatus();
    },
    onPathMoved: (source, destination, isDirectory) => {
      for (const file of openFiles) {
        if (file.path === source || (isDirectory && file.path.startsWith(`${source.replace(/\/+$/, '')}/`))) closeFile(file.path);
      }
      if (!isDirectory && activeFilePath === source) openFile(destination);
    },
    onPathDeleted: (path) => {
      for (const file of openFiles) {
        if (file.path === path || file.path.startsWith(`${path.replace(/\/+$/, '')}/`)) closeFile(file.path);
      }
    },
    onPathCreated: (path, isDirectory) => {
      if (!isDirectory) handleOpenFile(path);
    },
  });

  useEffect(() => {
    if (refreshToken < 0) return;
    refreshTree();
  }, [refreshTree, refreshToken]);

  const hideConfiguredFiles = preferences.codeHideConfiguredFiles;
  const lastHideConfiguredFilesRef = useRef(hideConfiguredFiles);
  useEffect(() => {
    if (projectRootStatus !== 'ready') return;
    if (lastHideConfiguredFilesRef.current === hideConfiguredFiles) return;
    lastHideConfiguredFilesRef.current = hideConfiguredFiles;
    void refreshTree();
  }, [hideConfiguredFiles, projectRootStatus, refreshTree]);

  useEffect(() => {
    void refreshGitStatus();
  }, [refreshGitStatus]);

  useEffect(() => {
    if (lastStatusRefreshTokenRef.current === refreshToken) return;
    lastStatusRefreshTokenRef.current = refreshToken;
    if (refreshToken < 0) return;
    scheduleRefreshGitStatus();
  }, [refreshToken, scheduleRefreshGitStatus]);

  useEffect(() => {
    if (workspaceVersion <= 0) return;
    scheduleRefreshGitStatus();
  }, [scheduleRefreshGitStatus, workspaceVersion]);

  useEffect(() => {
    if (workspaceVersion <= 0) return;
    if (lastTreeRefreshVersionRef.current === workspaceVersion) return;
    lastTreeRefreshVersionRef.current = workspaceVersion;
    // Surgical refresh: only the folder(s) that actually contain a changed path are
    // relisted, instead of relisting every expanded folder in the tree.
    void refreshPaths(changedPaths ?? []);
  }, [changedPaths, refreshPaths, workspaceVersion]);

  useEffect(() => {
    const handleRefresh = () => scheduleRefreshGitStatus();
    window.addEventListener(CODE_GIT_REFRESH_EVENT, handleRefresh);
    window.addEventListener('focus', handleRefresh);
    return () => {
      window.removeEventListener(CODE_GIT_REFRESH_EVENT, handleRefresh);
      window.removeEventListener('focus', handleRefresh);
      if (gitRefreshTimerRef.current) clearTimeout(gitRefreshTimerRef.current);
    };
  }, [scheduleRefreshGitStatus]);

  const handleToggle = (path: string) => {
    void toggleDirectory(path);
  };

  const relativePatternForNode = useCallback((node: FileNode): string => workspaceRelativePath(projectRoot, node.path) || node.name, [projectRoot]);

  const customHiddenPatterns = useMemo(() => {
    const defaults = new Set<string>(DEFAULT_CODE_EXPLORER_HIDDEN_PATTERNS.map((pattern) => pattern.toLowerCase()));
    return new Set(
      [...(preferences.codeHiddenFilePatterns ?? []), ...pendingHiddenPatterns]
        .filter((pattern) => !defaults.has(pattern.toLowerCase()))
        .map((pattern) => pattern.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')),
    );
  }, [pendingHiddenPatterns, preferences.codeHiddenFilePatterns]);

  const hideNode = useCallback(
    (node: FileNode) => {
      const pattern = relativePatternForNode(node);
      const nextPatterns = Array.from(new Set([...(preferences.codeHiddenFilePatterns ?? []), pattern]));
      setPendingHiddenPatterns((current) => Array.from(new Set([...current, pattern])));
      updatePreferences({
        codeHideConfiguredFiles: true,
        codeHiddenFilePatterns: nextPatterns,
      });
      setContextMenu(null);
    },
    [preferences.codeHiddenFilePatterns, relativePatternForNode, updatePreferences],
  );

  const unhideNode = useCallback(
    (node: FileNode) => {
      const pattern = relativePatternForNode(node);
      const normalizedPattern = pattern.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      setPendingHiddenPatterns((current) => current.filter((item) => item.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') !== normalizedPattern));
      updatePreferences({
        codeHiddenFilePatterns: (preferences.codeHiddenFilePatterns ?? []).filter(
          (item) => item.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') !== normalizedPattern,
        ),
      });
      setContextMenu(null);
    },
    [preferences.codeHiddenFilePatterns, relativePatternForNode, updatePreferences],
  );

  const openNodeContextMenu = useCallback((node: FileNode, event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setContextMenu({ node, x: event.clientX, y: event.clientY });
  }, []);

  const openRootContextMenu = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (event.target !== event.currentTarget) return;
      if (!projectRoot) return;
      event.preventDefault();
      setContextMenu({ node: null, x: event.clientX, y: event.clientY });
    },
    [projectRoot],
  );

  const openGridRootContextMenu = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (event.target !== event.currentTarget) return;
      if (!gridDirectory) return;
      event.preventDefault();
      setContextMenu({ node: null, x: event.clientX, y: event.clientY });
    },
    [gridDirectory],
  );

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  return (
    <aside style={asideStyle} aria-label={uiText('code.project.explorer.7ae8b4')}>
      {gitStatusError && (
        <InlineStatus tone="warning" compact title={uiText('code.git.status.unavailable.d4475a')} style={{ margin: '8px 8px 0' }}>
          {uiText('code.git.decorations.did.not.load.the.explorer.remains.available.97226f')}
        </InlineStatus>
      )}
      {treeError && (
        <InlineStatus tone="error" compact title={uiText('code.could.not.load.files.62e8f3')} style={{ margin: '8px 8px 0' }}>
          {treeError.message || uiText('code.try.reloading.the.project.files.d9c013')}
          {configuredProjectRoot ? uiText('code.configured.folder.a80d22', { value0: configuredProjectRoot }) : ''}
        </InlineStatus>
      )}
      {explorerViewMode === 'grid' ? (
        <>
          {!isTreeLoading && projectRootStatus === 'ready' && gridItems.length === 0 ? (
            <EmptyState
              icon="Folder"
              title={projectRoot ? uiText('code.no.visible.files.9c24f4') : uiText('code.open.a.folder.4f4a4e')}
              description={
                projectRoot
                  ? uiText('code.the.explorer.found.no.files.matching.the.current.filters.7e1cca')
                  : uiText('code.choose.a.folder.to.load.the.workspace.files.7ae824')
              }
              density="inline"
              role="status"
              actions={projectRoot ? [{ label: uiText('code.reload.files.ff8ef9'), onClick: () => void refreshTree() }] : undefined}
            />
          ) : (
            <CodeExplorerGridView
              items={gridItems}
              breadcrumbs={gridBreadcrumbs}
              activePath={activeFilePath}
              isLoading={isTreeLoading}
              canGoUp={Boolean(projectRoot && gridDirectory !== projectRoot)}
              fileIconFor={fileIconFor}
              resolvedIconForPath={resolvedIconForPath}
              statusForPath={statusForPath}
              onOpenFile={handleOpenFile}
              onOpenFileInBackground={handleOpenFileInBackground}
              gridFontSize={treeMetrics.gridFontSize}
              gridLabelFontSize={treeMetrics.gridLabelFontSize}
              onEnterDirectory={handleEnterGridDirectory}
              onGoUp={handleGridGoUp}
              onNavigateBreadcrumb={handleGridBreadcrumb}
              onContextMenu={openNodeContextMenu}
              onRootContextMenu={openGridRootContextMenu}
            />
          )}
        </>
      ) : (
        <div
          style={{ ...treeBodyStyle, fontSize: treeMetrics.fontSize }}
          role="tree"
          aria-label={uiText('code.file.tree.918cc2')}
          onContextMenu={openRootContextMenu}
        >
          {isTreeLoading && visibleRootNodes.length === 0 && projectRootStatus === 'ready' && (
            <InlineStatus compact>{uiText('code.loading.project.files.9b8d15')}</InlineStatus>
          )}
          {!isTreeLoading && projectRootStatus === 'ready' && visibleRootNodes.length === 0 ? (
            <EmptyState
              icon="Folder"
              title={projectRoot ? uiText('code.no.visible.files.9c24f4') : uiText('code.open.a.folder.4f4a4e')}
              description={
                projectRoot
                  ? uiText('code.the.file.tree.found.no.files.matching.the.current.6b8dde')
                  : uiText('code.choose.a.folder.to.load.the.workspace.file.tree.549fa0')
              }
              density="inline"
              role="status"
              actions={projectRoot ? [{ label: uiText('code.reload.tree.748bac'), onClick: () => void refreshTree() }] : undefined}
            />
          ) : null}
          {visibleRootNodes.length > 0 &&
            visibleRootNodes.map((node) => (
              <FileRow
                key={node.path}
                node={node}
                depth={0}
                activePath={activeFilePath}
                fileIconFor={fileIconFor}
                resolvedIconForPath={resolvedIconForPath}
                statusForPath={statusForPath}
                onOpen={handleOpenFile}
                onOpenInBackground={handleOpenFileInBackground}
                onToggle={handleToggle}
                onContextMenu={openNodeContextMenu}
                treeMetrics={treeMetrics}
              />
            ))}
        </div>
      )}
      {contextMenu && (
        <WorkspaceFileContextMenu
          label={contextMenu.node ? uiText('code.actions.for.18ac3d', { value0: contextMenu.node.name }) : uiText('code.project.actions.f5b7dc')}
          x={contextMenu.x}
          y={contextMenu.y}
          actions={
            contextMenu.node
              ? codeExplorerMenuActions({
                  node: contextMenu.node,
                  relativePath: workspaceRelativePath(projectRoot, contextMenu.node.path),
                  hidden: customHiddenPatterns.has(relativePatternForNode(contextMenu.node)),
                  fileActions,
                  onHide: hideNode,
                  onUnhide: unhideNode,
                  onOpenHtmlInBrowser: (path) => window.dispatchEvent(new CustomEvent('lilka:code:open-html-browser', { detail: { path } })),
                  onRename: setRenameTarget,
                  onDelete: setDeleteTarget,
                  onCreate: (directory, kind) => setCreateTarget({ directory, kind }),
                })
              : codeExplorerRootMenuActions({
                  projectRoot: explorerViewMode === 'grid' ? gridDirectory || projectRoot : projectRoot,
                  onCreate: (directory, kind) => setCreateTarget({ directory, kind }),
                })
          }
          onClose={() => setContextMenu(null)}
        />
      )}
      <RenameDialog
        isOpen={Boolean(renameTarget)}
        initialValue={renameTarget?.name ?? ''}
        title={uiText('code.rename.file.ed149c')}
        description={uiText('code.enter.the.new.name.for.this.file.or.folder.1f8e70')}
        inputLabel={uiText('code.new.name.2aab7b')}
        cancelLabel={uiText('components.cancel.c111e0')}
        confirmLabel={uiText('components.rename.5f9fc7')}
        isPending={fileActions.isRunning}
        onCancel={() => setRenameTarget(null)}
        onConfirm={(name) => {
          if (!renameTarget) return;
          void fileActions.rename(renameTarget, name).finally(() => setRenameTarget(null));
        }}
      />
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title={uiText('code.delete.86af59', { value0: deleteTarget?.isDirectory ? uiText('components.folder.46139b') : uiText('components.file.df562e') })}
        message={deleteTarget ? uiText('code.will.be.permanently.deleted.846bc1', { value0: deleteTarget.name }) : ''}
        confirmLabel={uiText('chat.delete.8e7c13')}
        isPending={fileActions.isRunning}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          void fileActions.deleteEntry(deleteTarget, true).finally(() => setDeleteTarget(null));
        }}
      />
      <RenameDialog
        isOpen={Boolean(createTarget)}
        initialValue=""
        title={createTarget?.kind === 'folder' ? uiText('code.new.folder.3a0708') : uiText('code.new.file.cf9b44')}
        description={createTarget?.kind === 'folder' ? uiText('code.enter.the.new.folder.name.c4ae21') : uiText('code.enter.the.new.file.name.6ab9fb')}
        inputLabel={createTarget?.kind === 'folder' ? uiText('code.folder.name.0d3f38') : uiText('code.file.name.ddccf2')}
        cancelLabel={uiText('components.cancel.c111e0')}
        confirmLabel={uiText('components.create.af3d3c')}
        isPending={fileActions.isRunning}
        onCancel={() => setCreateTarget(null)}
        onConfirm={(name) => {
          if (!createTarget) return;
          const path = joinWorkspacePath(createTarget.directory, name);
          const isFolder = createTarget.kind === 'folder';
          const run = async () => {
            const endWrite = beginWrite();
            try {
              if (isFolder) {
                await trpcClient.filesystemRouter.createDirectory.mutate({ path, projectRoot: workspaceBoundaryRoot });
              } else {
                await trpcClient.filesystemRouter.writeFile.mutate({ path, content: '', projectRoot: workspaceBoundaryRoot });
              }
            } finally {
              endWrite();
            }
          };
          void run()
            .then(() => {
              void refreshTree();
              void refreshGitStatus();
              if (!isFolder) handleOpenFile(path);
            })
            .catch((err) => {
              window.alert?.(err instanceof Error ? err.message : String(err));
            })
            .finally(() => setCreateTarget(null));
        }}
      />
    </aside>
  );
}

interface CodeExplorerMenuOptions {
  node: FileNode;
  relativePath: string;
  hidden: boolean;
  fileActions: ReturnType<typeof useWorkspaceFileActions>;
  onHide: (node: FileNode) => void;
  onUnhide: (node: FileNode) => void;
  onOpenHtmlInBrowser: (path: string) => void;
  onRename: (node: FileNode) => void;
  onDelete: (node: FileNode) => void;
  onCreate: (directory: string, kind: 'file' | 'folder') => void;
}

function codeExplorerMenuActions({
  node,
  relativePath,
  hidden,
  fileActions,
  onHide,
  onUnhide,
  onOpenHtmlInBrowser,
  onRename,
  onDelete,
  onCreate,
}: CodeExplorerMenuOptions): WorkspaceFileContextMenuAction[] {
  const actions: WorkspaceFileContextMenuAction[] = [];
  if (node.isDirectory) {
    actions.push(
      { id: 'new-file', label: uiText('code.new.file.cf9b44'), icon: 'File', onSelect: () => onCreate(node.path, 'file') },
      { id: 'new-folder', label: uiText('code.new.folder.3a0708'), icon: 'Folder', onSelect: () => onCreate(node.path, 'folder') },
    );
  }
  actions.push(
    { id: 'rename', label: uiText('components.rename.5f9fc7'), icon: 'File', separatorBefore: actions.length > 0, onSelect: () => onRename(node) },
    { id: 'duplicate', label: uiText('components.duplicate.c76882'), icon: 'Copy', onSelect: () => void fileActions.duplicate(node) },
    {
      id: hidden ? 'unhide' : 'hide',
      label: hidden ? uiText('components.show.in.explorer.49a866') : uiText('code.hide.from.explorer.f97310'),
      icon: hidden ? 'Eye' : 'EyeOff',
      onSelect: () => (hidden ? onUnhide(node) : onHide(node)),
    },
    { id: 'copy-path', label: uiText('code.copy.path.7e1428'), icon: 'Copy', separatorBefore: true, onSelect: () => void fileActions.copyPath(node.path) },
    {
      id: 'copy-relative-path',
      label: uiText('code.copy.relative.path.00f145'),
      icon: 'Copy',
      disabled: !relativePath,
      onSelect: () => void fileActions.copyPath(relativePath),
    },
    { id: 'delete', label: uiText('chat.delete.8e7c13'), icon: 'Trash', danger: true, separatorBefore: true, onSelect: () => onDelete(node) },
  );
  if (!node.isDirectory && /\.html?$/i.test(node.name)) {
    actions.push({ id: 'open-browser', label: uiText('code.open.in.browser.829f9c'), icon: 'Web', onSelect: () => onOpenHtmlInBrowser(node.path) });
  }
  return actions;
}

interface CodeExplorerRootMenuOptions {
  projectRoot: string;
  onCreate: (directory: string, kind: 'file' | 'folder') => void;
}

function codeExplorerRootMenuActions({ projectRoot, onCreate }: CodeExplorerRootMenuOptions): WorkspaceFileContextMenuAction[] {
  return [
    { id: 'new-file', label: uiText('code.new.file.cf9b44'), icon: 'File', onSelect: () => onCreate(projectRoot, 'file') },
    { id: 'new-folder', label: uiText('code.new.folder.3a0708'), icon: 'Folder', onSelect: () => onCreate(projectRoot, 'folder') },
  ];
}
