import { useEditor } from '@client/lilka/features/code/contexts/EditorContext';
import { useProject } from '@client/lilka/features/code/contexts/ProjectContext';
import { type FileNode, useFileTree } from '@client/lilka/features/code/hooks/useFileTree';
import { type CSSProperties, type MouseEvent, useEffect, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { trpc } from '@/client/lilka/service';
import { FolderBrowser } from '../FolderBrowser/FolderBrowser';

const asideStyle: CSSProperties = {
  width: 220,
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderRight: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
};

const headerStyle: CSSProperties = {
  padding: '10px 12px 8px',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
};

const headerLabelStyle: CSSProperties = {
  fontSize: 10.5,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  fontWeight: 600,
  color: 'var(--lk-fg-2)',
};

const projectLabelStyle: CSSProperties = {
  padding: '4px 6px 6px',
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

const gitFooterStyle: CSSProperties = {
  padding: 10,
  borderTop: '1px solid var(--lk-border)',
  fontSize: 11,
  color: 'var(--lk-fg-3)',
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
  onOpen: (path: string) => void;
  onToggle: (path: string) => void;
}

function FileRow({ node, depth, activePath, onOpen, onToggle }: FileRowProps) {
  const pad = 6 + depth * 12;

  if (node.isDirectory) {
    const accent = isSpecsNode(node);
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
            background: 'transparent',
            cursor: 'pointer',
            color: accent ? 'var(--lk-accent)' : 'var(--lk-fg-2)',
            fontFamily: 'inherit',
            fontSize: 12,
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
          {accent ? (
            <Icon name="Sparkles" size="sm" style={{ color: 'var(--lk-accent)', width: 12, height: 12 }} />
          ) : (
            <Icon name="Folder" size="sm" style={{ color: 'var(--lk-fg-3)', width: 12, height: 12 }} />
          )}
          <span>{node.name}</span>
        </button>
        {node.isExpanded &&
          node.children?.map((child) => (
            <FileRow key={child.path} node={child} depth={depth + 1} activePath={activePath} onOpen={onOpen} onToggle={onToggle} />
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
        background: active ? 'var(--lk-panel)' : 'transparent',
        cursor: 'pointer',
        color: active ? 'var(--lk-fg)' : 'var(--lk-fg-2)',
        fontSize: 12,
      }}
    >
      <Icon name="File" size="sm" style={{ color: ai ? 'var(--lk-accent)' : 'var(--lk-fg-4)', width: 12, height: 12 }} />
      <span style={{ flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{node.name}</span>
      {ai && <Icon name="Sparkles" size="sm" style={{ color: 'var(--lk-accent)', width: 9, height: 9 }} />}
    </button>
  );
}

export function CodeExplorer() {
  const { projectRoot, projectName, setProjectRoot } = useProject();
  const { openFile, activeFilePath } = useEditor();
  const { tree, loadRoot, toggleDirectory } = useFileTree(projectRoot);
  const [folderBrowserOpen, setFolderBrowserOpen] = useState(false);
  const branchQuery = trpc.gitRouter.currentBranch.useQuery({ cwd: projectRoot }, { enabled: !!projectRoot, refetchInterval: 10000 });
  const statusQuery = trpc.gitRouter.status.useQuery({ cwd: projectRoot }, { enabled: !!projectRoot, refetchInterval: 10000 });
  const branchLabel = branchQuery.data?.branch ?? '—';
  const changedCount = statusQuery.data?.entries.filter((e) => e.unstaged).length ?? 0;
  const stagedCount = statusQuery.data?.entries.filter((e) => e.staged).length ?? 0;

  useEffect(() => {
    loadRoot();
  }, [loadRoot]);

  const handleToggle = (path: string) => {
    void toggleDirectory(path);
  };

  const handleSelectProject = (path: string) => {
    setProjectRoot(path);
    setFolderBrowserOpen(false);
  };

  return (
    <aside style={asideStyle} aria-label="Project explorer">
      {folderBrowserOpen && <FolderBrowser onSelect={handleSelectProject} onCancel={() => setFolderBrowserOpen(false)} />}
      <div style={headerStyle}>
        <div style={headerLabelStyle}>Explorer</div>
        <div style={{ flex: 1 }} />
        <button
          type="button"
          className="lk-btn lk-ghost lk-sm lk-icon"
          title="Trocar pasta"
          aria-label="Trocar pasta"
          onClick={() => setFolderBrowserOpen(true)}
        >
          <Icon name="Folder" size="sm" />
        </button>
        <button type="button" className="lk-btn lk-ghost lk-sm lk-icon" title="Refresh" aria-label="Refresh" onClick={() => void loadRoot()}>
          <Icon name="Refresh" size="sm" />
        </button>
      </div>
      <div style={treeBodyStyle}>
        <div style={projectLabelStyle}>{projectName || 'no project'}</div>
        {tree.length === 0 ? (
          <div style={{ padding: '12px 8px', fontSize: 11, color: 'var(--lk-fg-3)', textAlign: 'center' }}>No files</div>
        ) : (
          tree.map((node) => <FileRow key={node.path} node={node} depth={0} activePath={activeFilePath} onOpen={openFile} onToggle={handleToggle} />)
        )}
      </div>
      <div style={gitFooterStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
          <Icon name="Git" size="sm" />
          <b style={{ color: 'var(--lk-fg-2)' }}>{branchLabel}</b>
        </div>
        <div style={{ fontFamily: 'var(--lk-ff-mono)', fontSize: 10.5 }}>
          {changedCount} changed · {stagedCount} staged
        </div>
      </div>
    </aside>
  );
}
