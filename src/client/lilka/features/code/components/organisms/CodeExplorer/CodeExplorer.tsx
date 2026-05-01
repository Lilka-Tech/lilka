import { useEditor } from '@client/lilka/features/code/contexts/EditorContext';
import { useProject } from '@client/lilka/features/code/contexts/ProjectContext';
import { type FileNode, useFileTree } from '@client/lilka/features/code/hooks/useFileTree';
import { type CSSProperties, type MouseEvent, useCallback, useEffect, useMemo } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { type FileSystemIconTarget, useFileSystemIconResolver, useResolvedFileSystemIcons } from '@/client/lilka/features/appearance/hooks';
import { getCodiconForFile } from '@/client/lilka/features/appearance/vscode-icons';
import { trpc } from '@/client/lilka/service';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';

const asideStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  overflow: 'hidden',
};

const projectLabelStyle: CSSProperties = {
  padding: '8px 6px 6px',
  fontSize: 10.5,
  color: 'var(--lk-fg-3)',
  fontWeight: 600,
  letterSpacing: 0.4,
  textTransform: 'uppercase',
};

const treeBodyStyle: CSSProperties = {
  padding: '2px 6px 10px',
  overflowY: 'auto',
  flex: 1,
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 12,
};

type GitStatusKind = 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked';

interface GitTreeStatus {
  kind: GitStatusKind;
  label: string;
  title: string;
  color: string;
}

interface CodeExplorerProps {
  refreshToken?: number;
}

const GIT_STATUS_META: Record<GitStatusKind, GitTreeStatus> = {
  modified: { kind: 'modified', label: 'M', title: 'Modified', color: 'var(--lk-run)' },
  added: { kind: 'added', label: 'A', title: 'Added', color: 'var(--lk-ok)' },
  deleted: { kind: 'deleted', label: 'D', title: 'Deleted', color: 'var(--lk-err)' },
  renamed: { kind: 'renamed', label: 'R', title: 'Renamed', color: 'var(--lk-accent)' },
  untracked: { kind: 'untracked', label: 'U', title: 'Untracked', color: 'var(--lk-accent)' },
};

const GIT_STATUS_PRIORITY: Record<GitStatusKind, number> = {
  deleted: 5,
  renamed: 4,
  added: 3,
  untracked: 2,
  modified: 1,
};

type GitStatusEntry = {
  path: string;
  indexStatus: string;
  workStatus: string;
  staged: boolean;
  unstaged: boolean;
};

function isSpecsNode(node: FileNode): boolean {
  return node.isDirectory && node.name === '.specs';
}

function isAiSpecFile(node: FileNode): boolean {
  return !node.isDirectory && node.path.includes('/.specs/') && /\.(md|mdx)$/i.test(node.name);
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
}

function FileRow({ node, depth, activePath, fileIconFor, resolvedIconForPath, statusForPath, deletedChildrenForPath, onOpen, onToggle }: FileRowProps) {
  const pad = 6 + depth * 12;
  const gitStatus = statusForPath(node.path, node.isDirectory);
  const statusBackground = gitStatus ? `color-mix(in srgb, ${gitStatus.color} 10%, transparent)` : 'transparent';

  if (node.isDirectory) {
    const accent = isSpecsNode(node);
    const children = node.isExpanded ? [...(node.children ?? []), ...deletedChildrenForPath(node.path)] : [];
    return (
      <>
        <button
          type="button"
          onClick={(e: MouseEvent) => {
            e.preventDefault();
            onToggle(node.path);
          }}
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
            color: accent ? 'var(--lk-accent)' : 'var(--lk-fg-2)',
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
          <i
            className={`codicon ${getCodiconForFile(node.name, true, node.isExpanded ?? false)}`}
            style={{ fontSize: 14, color: accent ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }}
          />
          <span style={{ flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{node.name}</span>
          {gitStatus && <GitStatusBadge status={gitStatus} />}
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
          />
        ))}
      </>
    );
  }

  const active = activePath === node.path;
  const ai = isAiSpecFile(node);
  return (
    <button
      type="button"
      onClick={() => onOpen(node.path)}
      style={{
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        padding: `3px 6px 3px ${pad + 10}px`,
        border: 0,
        borderLeft: gitStatus ? `2px solid ${gitStatus.color}` : '2px solid transparent',
        background: active ? 'var(--lk-panel)' : statusBackground,
        cursor: 'pointer',
        color: gitStatus?.kind === 'deleted' ? 'var(--lk-fg-4)' : active ? 'var(--lk-fg)' : 'var(--lk-fg-2)',
        fontSize: 12,
        minHeight: 22,
      }}
      disabled={gitStatus?.kind === 'deleted'}
      title={gitStatus?.kind === 'deleted' ? `${node.name} (${gitStatus.title})` : node.name}
    >
      <i className={`codicon ${getCodiconForFile(node.name, false, false)}`} style={{ fontSize: 14, color: ai ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }} />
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
      {gitStatus && <GitStatusBadge status={gitStatus} />}
    </button>
  );
}

function GitStatusBadge({ status }: { status: GitTreeStatus }) {
  return (
    <span
      title={status.title}
      style={{
        width: 16,
        flexShrink: 0,
        color: status.color,
        fontSize: 10,
        fontWeight: 700,
        textAlign: 'center',
      }}
    >
      {status.label}
    </span>
  );
}

function toRelativePath(rootPath: string, absolutePath: string): string {
  const normalizedRoot = rootPath.replace(/\/+$/, '');
  if (absolutePath === normalizedRoot) return '';
  if (absolutePath.startsWith(`${normalizedRoot}/`)) return absolutePath.slice(normalizedRoot.length + 1);
  return absolutePath;
}

function parentPath(relativePath: string): string {
  const lastSlash = relativePath.lastIndexOf('/');
  return lastSlash === -1 ? '' : relativePath.slice(0, lastSlash);
}

function fileName(relativePath: string): string {
  const lastSlash = relativePath.lastIndexOf('/');
  return lastSlash === -1 ? relativePath : relativePath.slice(lastSlash + 1);
}

function statusKindForEntry(entry: GitStatusEntry): GitStatusKind {
  if (entry.indexStatus === '?' || entry.workStatus === '?') return 'untracked';
  if (entry.indexStatus === 'D' || entry.workStatus === 'D') return 'deleted';
  if (entry.indexStatus === 'R' || entry.workStatus === 'R') return 'renamed';
  if (entry.indexStatus === 'A' || entry.workStatus === 'A') return 'added';
  return 'modified';
}

function pickHigherPriorityStatus(current: GitTreeStatus | null, next: GitTreeStatus): GitTreeStatus {
  if (!current) return next;
  return GIT_STATUS_PRIORITY[next.kind] > GIT_STATUS_PRIORITY[current.kind] ? next : current;
}

function collectVisibleIconTargets(nodes: FileNode[], projectRoot: string, deletedNodesByParent: Map<string, FileNode[]>): FileSystemIconTarget[] {
  const targets: FileSystemIconTarget[] = [];
  const visit = (node: FileNode) => {
    const relativePath = toRelativePath(projectRoot, node.path);
    targets.push({
      key: node.path,
      name: node.name,
      isDirectory: node.isDirectory,
      path: relativePath,
      isExpanded: node.isExpanded,
    });
    if (!node.isDirectory || !node.isExpanded) return;
    const children = [...(node.children ?? []), ...(deletedNodesByParent.get(relativePath) ?? [])];
    for (const child of children) visit(child);
  };
  for (const node of nodes) visit(node);
  return targets;
}

export function CodeExplorer({ refreshToken = 0 }: CodeExplorerProps) {
  const { projectRoot, projectName } = useProject();
  const { openFile, activeFilePath } = useEditor();
  const { tree, loadRoot, toggleDirectory } = useFileTree(projectRoot);
  const fileIconFor = useFileSystemIconResolver('code');
  const statusQuery = trpc.gitRouter.status.useQuery({ cwd: projectRoot }, { enabled: !!projectRoot, refetchInterval: 10000 });
  const statusEntries = useMemo(() => statusQuery.data?.entries ?? [], [statusQuery.data?.entries]);
  const exactStatusByPath = useMemo(() => {
    const statuses = new Map<string, GitTreeStatus>();
    for (const entry of statusEntries) {
      const kind = statusKindForEntry(entry);
      const next = GIT_STATUS_META[kind];
      statuses.set(entry.path, pickHigherPriorityStatus(statuses.get(entry.path) ?? null, next));
    }
    return statuses;
  }, [statusEntries]);
  const deletedNodesByParent = useMemo(() => {
    const nodesByParent = new Map<string, FileNode[]>();
    for (const entry of statusEntries) {
      if (statusKindForEntry(entry) !== 'deleted') continue;
      const parent = parentPath(entry.path);
      const nodes = nodesByParent.get(parent) ?? [];
      nodes.push({
        name: fileName(entry.path),
        path: `${projectRoot.replace(/\/+$/, '')}/${entry.path}`,
        isDirectory: false,
      });
      nodesByParent.set(parent, nodes);
    }
    return nodesByParent;
  }, [projectRoot, statusEntries]);
  const visibleRootNodes = useMemo(() => [...tree, ...(deletedNodesByParent.get('') ?? [])], [deletedNodesByParent, tree]);
  const iconTargets = useMemo(
    () => collectVisibleIconTargets(visibleRootNodes, projectRoot, deletedNodesByParent),
    [deletedNodesByParent, projectRoot, visibleRootNodes],
  );
  const resolvedIcons = useResolvedFileSystemIcons('code', iconTargets);
  const resolvedIconForPath = useCallback((path: string) => resolvedIcons.get(path), [resolvedIcons]);

  useEffect(() => {
    if (refreshToken < 0) return;
    loadRoot();
    void statusQuery.refetch();
  }, [loadRoot, refreshToken, statusQuery.refetch]);

  const handleToggle = (path: string) => {
    void toggleDirectory(path);
  };

  const statusForPath = (path: string, isDirectory: boolean): GitTreeStatus | null => {
    const relativePath = toRelativePath(projectRoot, path);
    const exact = exactStatusByPath.get(relativePath) ?? null;
    if (!isDirectory) return exact;
    let status = exact;
    const prefix = relativePath ? `${relativePath}/` : '';
    for (const [changedPath, changedStatus] of exactStatusByPath) {
      if (changedPath.startsWith(prefix) && changedPath !== relativePath) {
        status = pickHigherPriorityStatus(status, changedStatus);
      }
    }
    return status;
  };

  const deletedChildrenForPath = (path: string): FileNode[] => {
    const relativePath = toRelativePath(projectRoot, path);
    return deletedNodesByParent.get(relativePath) ?? [];
  };

  return (
    <aside style={asideStyle} aria-label="Project explorer">
      <div style={treeBodyStyle}>
        <div style={projectLabelStyle}>{projectName || 'no project'}</div>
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
            />
          ))
        )}
      </div>
    </aside>
  );
}
