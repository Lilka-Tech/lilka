import { useEditor } from '@client/lilka/features/code/contexts/EditorContext';
import { useProject } from '@client/lilka/features/code/contexts/ProjectContext';
import {
  DEFAULT_CODE_EXPLORER_HIDDEN_PATTERNS,
  type FileNode,
  filterCodeExplorerProtectedNodes,
  isCodeExplorerVisiblePath,
  useFileTree,
} from '@client/lilka/features/code/hooks/useFileTree';
import { type GitStatusEntry, type GitTreeStatus, toRelativePath, useGitStatusDecorations } from '@client/lilka/features/code/hooks/useGitStatusDecorations';
import { type CSSProperties, type DragEvent, type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { FileSystemIconGlyph } from '@/client/lilka/components/molecules/FileSystemIcon';
import { useWorkspacePreferences } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { type FileSystemIconTarget, useFileSystemIconResolver, useResolvedFileSystemIcons } from '@/client/lilka/features/appearance/hooks';
import {
  useWorkspaceFileActions,
  WorkspaceFileContextMenu,
  type WorkspaceFileContextMenuAction,
  WorkspaceGitStatusBadge,
  workspaceRelativePath,
} from '@/client/lilka/features/workspace-files';
import { LILKA_FILE_CONTEXT_MIME } from '@/client/lilka/hooks/useAttachments';
import { trpcClient } from '@/client/lilka/service';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';

const asideStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  overflow: 'hidden',
};

const projectLabelStyle: CSSProperties = {
  minWidth: 0,
  fontSize: 10.5,
  color: 'var(--lk-fg-3)',
  fontWeight: 600,
  letterSpacing: 0.4,
  textTransform: 'uppercase',
};

const explorerHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  minHeight: 30,
  padding: '6px 6px 4px',
};

const treeBodyStyle: CSSProperties = {
  padding: '2px 6px 10px',
  overflowY: 'auto',
  flex: 1,
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 12,
};

const TREE_ROW_BASE_PADDING = 6;
const TREE_ROW_INDENT = 12;
const TREE_ROW_MAX_INDENT_DEPTH = 14;
const TREE_FILE_ICON_OFFSET = 10;

interface CodeExplorerProps {
  refreshToken?: number;
}

interface CodeGitStatusSnapshot {
  root: string;
  entries: GitStatusEntry[];
  ignoredPaths: string[];
}

function isSpecsNode(node: FileNode): boolean {
  return node.isDirectory && node.name === '.specs';
}

function isAiSpecFile(node: FileNode): boolean {
  return !node.isDirectory && node.path.includes('/.specs/') && /\.(md|mdx)$/i.test(node.name);
}

function iconColorForStatus(status: GitTreeStatus | null, fallback: string): string {
  return status?.kind === 'ignored' ? 'var(--lk-fg-4)' : fallback;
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
  deletedChildrenForPath: (path: string) => FileNode[];
  onOpen: (path: string) => void;
  onToggle: (path: string) => void;
  onContextMenu: (node: FileNode, event: MouseEvent<HTMLElement>) => void;
}

function FileRow({
  node,
  depth,
  activePath,
  fileIconFor,
  resolvedIconForPath,
  statusForPath,
  deletedChildrenForPath,
  onOpen,
  onToggle,
  onContextMenu,
}: FileRowProps) {
  const pad = treeRowPaddingLeft(depth);
  const gitStatus = statusForPath(node.path, node.isDirectory);
  const ignored = gitStatus?.kind === 'ignored';
  const statusBackground = gitStatus && !ignored ? `color-mix(in srgb, ${gitStatus.color} 10%, transparent)` : 'transparent';

  if (node.isDirectory) {
    const accent = isSpecsNode(node);
    const children = node.isExpanded ? [...(node.children ?? []), ...deletedChildrenForPath(node.path)] : [];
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
            padding: `3px 6px 3px ${pad}px`,
            border: 0,
            borderLeft: gitStatus ? `2px solid ${gitStatus.color}` : '2px solid transparent',
            background: statusBackground,
            cursor: 'pointer',
            color: rowColor,
            fontFamily: 'inherit',
            fontSize: 12,
            minHeight: 22,
          }}
        >
          <Icon
            name="ChevR"
            size="sm"
            style={{
              width: 10,
              height: 10,
              transform: node.isExpanded ? 'rotate(90deg)' : 'none',
              color: 'var(--lk-fg-4)',
              transition: 'transform 0.12s',
            }}
          />
          <FileSystemIconGlyph
            icon={fileIconFor(node.name, true, node.isExpanded ?? false)}
            resolvedIcon={resolvedIconForPath(node.path)}
            isDirectory
            color={iconColorForStatus(gitStatus, accent ? 'var(--lk-accent)' : 'var(--lk-fg-3)')}
          />
          <span style={{ flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{node.name}</span>
          {gitStatus && <WorkspaceGitStatusBadge status={gitStatus} />}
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
            deletedChildrenForPath={deletedChildrenForPath}
            onOpen={onOpen}
            onToggle={onToggle}
            onContextMenu={onContextMenu}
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
      onContextMenu={(event) => onContextMenu(node, event)}
      draggable={gitStatus?.kind !== 'deleted'}
      onDragStart={(event) => startFileDrag(event, node)}
      style={{
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        padding: `3px 6px 3px ${treeRowPaddingLeft(depth, TREE_FILE_ICON_OFFSET)}px`,
        border: 0,
        borderLeft: gitStatus ? `2px solid ${gitStatus.color}` : '2px solid transparent',
        background: active ? 'var(--lk-panel)' : statusBackground,
        cursor: 'pointer',
        color: rowColor,
        fontSize: 12,
        minHeight: 22,
      }}
      disabled={gitStatus?.kind === 'deleted'}
      title={gitStatus?.kind === 'deleted' ? `${node.name} (${gitStatus.title})` : node.name}
    >
      <FileSystemIconGlyph
        icon={fileIconFor(node.name, false, false)}
        resolvedIcon={resolvedIconForPath(node.path)}
        isDirectory={false}
        color={iconColorForStatus(gitStatus, ai ? 'var(--lk-accent)' : 'var(--lk-fg-4)')}
      />
      <span
        style={{
          flex: 1,
          textAlign: 'left',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          textDecoration: gitStatus?.kind === 'deleted' ? 'line-through' : 'none',
        }}
      >
        {node.name}
      </span>
      {ai && <Icon name="Sparkles" size="sm" style={{ color: 'var(--lk-accent)', width: 9, height: 9 }} />}
      {gitStatus && <WorkspaceGitStatusBadge status={gitStatus} />}
    </button>
  );
}

function collectVisibleIconTargets(nodes: FileNode[], gitRoot: string, deletedChildrenForPath: (path: string) => FileNode[]): FileSystemIconTarget[] {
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
    const children = [...(node.children ?? []), ...deletedChildrenForPath(node.path)];
    for (const child of children) visit(child);
  };
  for (const node of nodes) visit(node);
  return targets;
}

export function CodeExplorer({ refreshToken = 0 }: CodeExplorerProps) {
  const { projectRoot, projectName } = useProject();
  const { openFile, closeFile, openFiles, activeFilePath } = useEditor();
  const { preferences, updatePreferences } = useWorkspacePreferences();
  const [pendingHiddenPatterns, setPendingHiddenPatterns] = useState<string[]>([]);
  const [contextMenu, setContextMenu] = useState<{ node: FileNode; x: number; y: number } | null>(null);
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
  const { tree, loadRoot, toggleDirectory } = useFileTree(projectRoot, visibilityOptions);
  const lastStatusRefreshTokenRef = useRef(refreshToken);
  const fileIconFor = useFileSystemIconResolver('code');
  const [gitStatusSnapshot, setGitStatusSnapshot] = useState<CodeGitStatusSnapshot | null>(null);
  const refreshGitStatus = useCallback(async () => {
    if (!projectRoot) {
      setGitStatusSnapshot(null);
      return;
    }
    const status = await trpcClient.gitRouter.status.query({ cwd: projectRoot });
    setGitStatusSnapshot({
      root: status.root,
      entries: status.entries,
      ignoredPaths: status.ignoredPaths,
    });
  }, [projectRoot]);
  const gitRoot = gitStatusSnapshot?.root || projectRoot;
  const statusEntries = gitStatusSnapshot?.entries ?? [];
  const ignoredPaths = gitStatusSnapshot?.ignoredPaths ?? [];
  const gitVisibilityOptions = useMemo(
    () => ({
      ...visibilityOptions,
      isVisiblePath: (path: string) => isCodeExplorerVisiblePath(path, visibilityOptions),
    }),
    [visibilityOptions],
  );
  const { deletedChildrenForPath, isGitIgnoredPath, statusForPath } = useGitStatusDecorations(gitRoot, statusEntries, ignoredPaths, gitVisibilityOptions);

  const visibleRootNodesRaw = useMemo(() => [...tree, ...deletedChildrenForPath(projectRoot)], [deletedChildrenForPath, projectRoot, tree]);
  const showProtectedFiles = !preferences.codeHideConfiguredFiles;
  const visibleRootNodes = useMemo(
    () => filterCodeExplorerProtectedNodes(visibleRootNodesRaw, visibilityOptions, isGitIgnoredPath),
    [isGitIgnoredPath, visibilityOptions, visibleRootNodesRaw],
  );
  const iconTargets = useMemo(
    () => collectVisibleIconTargets(visibleRootNodes, gitRoot, deletedChildrenForPath),
    [deletedChildrenForPath, gitRoot, visibleRootNodes],
  );
  const resolvedIcons = useResolvedFileSystemIcons('code', iconTargets);
  const resolvedIconForPath = useCallback((path: string) => resolvedIcons.get(path), [resolvedIcons]);
  const fileActions = useWorkspaceFileActions({
    onActionSettled: () => {
      setContextMenu(null);
      void loadRoot();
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
      if (!isDirectory) openFile(path);
    },
  });

  useEffect(() => {
    if (refreshToken < 0) return;
    loadRoot();
  }, [loadRoot, refreshToken]);

  useEffect(() => {
    void refreshGitStatus();
  }, [refreshGitStatus]);

  useEffect(() => {
    if (lastStatusRefreshTokenRef.current === refreshToken) return;
    lastStatusRefreshTokenRef.current = refreshToken;
    if (refreshToken < 0) return;
    void refreshGitStatus();
  }, [refreshGitStatus, refreshToken]);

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

  const toggleProtectedFilesVisibility = useCallback(() => {
    updatePreferences({
      codeHideConfiguredFiles: showProtectedFiles,
    });
    if (showProtectedFiles) void refreshGitStatus();
  }, [refreshGitStatus, showProtectedFiles, updatePreferences]);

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
    <aside style={asideStyle} aria-label="Project explorer">
      <div style={treeBodyStyle}>
        <div style={explorerHeaderStyle}>
          <div style={{ ...projectLabelStyle, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{projectName || 'no project'}</div>
          <button
            type="button"
            className="lk-btn lk-ghost lk-sm lk-icon"
            aria-pressed={!showProtectedFiles}
            aria-label={showProtectedFiles ? 'Ocultar arquivos protegidos' : 'Mostrar arquivos protegidos'}
            title={showProtectedFiles ? 'Ocultar arquivos protegidos' : 'Mostrar arquivos protegidos'}
            onClick={toggleProtectedFilesVisibility}
            style={{ width: 24, height: 24 }}
          >
            <Icon name={showProtectedFiles ? 'Eye' : 'EyeOff'} size="sm" />
          </button>
        </div>
        {visibleRootNodes.length === 0 ? (
          <div style={{ padding: '12px 8px', fontSize: 11, color: 'var(--lk-fg-3)', textAlign: 'center' }}>No files</div>
        ) : (
          visibleRootNodes.map((node) => (
            <FileRow
              key={node.path}
              node={node}
              depth={0}
              activePath={activeFilePath}
              fileIconFor={fileIconFor}
              resolvedIconForPath={resolvedIconForPath}
              statusForPath={statusForPath}
              deletedChildrenForPath={deletedChildrenForPath}
              onOpen={openFile}
              onToggle={handleToggle}
              onContextMenu={openNodeContextMenu}
            />
          ))
        )}
      </div>
      {contextMenu && (
        <WorkspaceFileContextMenu
          label={`Ações de ${contextMenu.node.name}`}
          x={contextMenu.x}
          y={contextMenu.y}
          actions={codeExplorerMenuActions({
            node: contextMenu.node,
            relativePath: workspaceRelativePath(projectRoot, contextMenu.node.path),
            hidden: customHiddenPatterns.has(relativePatternForNode(contextMenu.node)),
            fileActions,
            onHide: hideNode,
            onUnhide: unhideNode,
          })}
          onClose={() => setContextMenu(null)}
        />
      )}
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
}

function codeExplorerMenuActions({ node, relativePath, hidden, fileActions, onHide, onUnhide }: CodeExplorerMenuOptions): WorkspaceFileContextMenuAction[] {
  const actions: WorkspaceFileContextMenuAction[] = [];
  if (node.isDirectory) {
    actions.push(
      { id: 'new-file', label: 'Novo arquivo', icon: 'File', onSelect: () => void fileActions.createFile(node) },
      { id: 'new-folder', label: 'Nova pasta', icon: 'Folder', onSelect: () => void fileActions.createFolder(node) },
    );
  }
  actions.push(
    { id: 'rename', label: 'Renomear', icon: 'File', separatorBefore: actions.length > 0, onSelect: () => void fileActions.rename(node) },
    { id: 'duplicate', label: 'Duplicar', icon: 'Copy', onSelect: () => void fileActions.duplicate(node) },
    {
      id: hidden ? 'unhide' : 'hide',
      label: hidden ? 'Mostrar no explorer' : 'Ocultar do explorer',
      icon: hidden ? 'Eye' : 'EyeOff',
      onSelect: () => (hidden ? onUnhide(node) : onHide(node)),
    },
    { id: 'copy-path', label: 'Copiar caminho', icon: 'Copy', separatorBefore: true, onSelect: () => void fileActions.copyPath(node.path) },
    {
      id: 'copy-relative-path',
      label: 'Copiar caminho relativo',
      icon: 'Copy',
      disabled: !relativePath,
      onSelect: () => void fileActions.copyPath(relativePath),
    },
    { id: 'delete', label: 'Excluir', icon: 'Trash', danger: true, separatorBefore: true, onSelect: () => void fileActions.deleteEntry(node) },
  );
  return actions;
}
