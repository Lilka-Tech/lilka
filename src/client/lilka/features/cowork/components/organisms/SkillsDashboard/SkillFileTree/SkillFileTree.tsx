import type React from 'react';
import { useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/ui/icon';
import { Typography } from '@/client/lilka/components/ui/typography';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { useConfirm } from '@/client/lilka/hooks/useConfirm';
import type { SkillFile } from '../types';

interface SkillFileTreeProps {
  files: SkillFile[];
  activeFileId: string | null;
  onFileSelect: (file: SkillFile) => void;
  onCreateFile: (path: string) => void;
  onDeleteFile: (fileId: string) => void;
  onDeleteFolder: (folderPath: string) => void;
}

interface TreeNode {
  name: string;
  fullPath: string;
  type: 'file' | 'folder';
  file?: SkillFile;
  children: TreeNode[];
}

function getFileIcon(filename: string): 'file-text' | 'gear' | 'code' | 'file' {
  const ext = filename.split('.').pop()?.toLowerCase();
  if (ext === 'md') return 'file-text';
  if (ext === 'json') return 'gear';
  if (['sh', 'py', 'ts', 'js'].includes(ext ?? '')) return 'code';
  return 'file';
}

function buildTree(files: SkillFile[]): TreeNode[] {
  const root: TreeNode[] = [];

  for (const file of files) {
    const parts = file.path.split('/').filter(Boolean);
    let currentLevel = root;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const isLast = i === parts.length - 1;
      const fullPath = parts.slice(0, i + 1).join('/');

      const existing = currentLevel.find((n) => n.name === part);

      if (existing) {
        if (isLast) {
          existing.file = file;
          existing.type = 'file';
        }
        currentLevel = existing.children;
      } else {
        const node: TreeNode = {
          name: part,
          fullPath,
          type: isLast ? 'file' : 'folder',
          file: isLast ? file : undefined,
          children: [],
        };
        currentLevel.push(node);
        currentLevel = node.children;
      }
    }
  }

  return root;
}

interface TreeNodeItemProps {
  node: TreeNode;
  depth: number;
  activeFileId: string | null;
  expandedFolders: Set<string>;
  onToggleFolder: (path: string) => void;
  onFileSelect: (file: SkillFile) => void;
  onDeleteFile: (fileId: string) => void;
  onDeleteFolder: (folderPath: string) => void;
  onConfirmDelete: (options: { title: string; message: string; confirmLabel: string }) => Promise<boolean>;
}

const TreeNodeItem: React.FC<TreeNodeItemProps> = ({
  node,
  depth,
  activeFileId,
  expandedFolders,
  onToggleFolder,
  onFileSelect,
  onDeleteFile,
  onDeleteFolder,
  onConfirmDelete,
}) => {
  const [hovered, setHovered] = useState(false);
  const isExpanded = expandedFolders.has(node.fullPath);
  const isActive = node.type === 'file' && node.file?.id === activeFileId;

  const rowStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 'var(--spacing-1)',
    paddingLeft: `calc(var(--spacing-2) + ${depth * 16}px)`,
    paddingRight: 'var(--spacing-2)',
    paddingTop: 'var(--spacing-1)',
    paddingBottom: 'var(--spacing-1)',
    cursor: 'pointer',
    borderRadius: 4,
    backgroundColor: isActive ? 'var(--accent-container)' : hovered ? 'var(--surface-container-low)' : 'transparent',
    color: isActive ? 'var(--accent)' : 'var(--on-surface)',
    userSelect: 'none',
  };

  const labelStyle: React.CSSProperties = {
    flex: 1,
    fontSize: 'var(--text-sm)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: isActive ? 'var(--accent)' : 'var(--on-surface)',
  };

  const deleteButtonStyle: React.CSSProperties = {
    display: hovered ? 'flex' : 'none',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    padding: 2,
    color: 'var(--on-surface-variant)',
    borderRadius: 3,
    flexShrink: 0,
  };

  const handleClick = () => {
    if (node.type === 'folder') {
      onToggleFolder(node.fullPath);
    } else if (node.file) {
      onFileSelect(node.file);
    }
  };

  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (node.type === 'folder') {
      const confirmed = await onConfirmDelete({
        title: 'Deletar Pasta',
        message: `Deletar pasta "${node.fullPath}" e todos os arquivos dentro?`,
        confirmLabel: 'Deletar',
      });
      if (confirmed) onDeleteFolder(node.fullPath);
    } else if (node.file) {
      const confirmed = await onConfirmDelete({
        title: 'Deletar Arquivo',
        message: `Deletar "${node.file.path}"?`,
        confirmLabel: 'Deletar',
      });
      if (confirmed) onDeleteFile(node.file.id);
    }
  };

  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: nested <button> for delete prevents using <button> here; role="button" keeps semantics */}
      <div
        style={rowStyle}
        role="button"
        tabIndex={0}
        onClick={handleClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleClick();
          }
        }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        {node.type === 'folder' ? (
          <>
            <Icon
              name="chevron-right"
              size={12}
              style={{
                flexShrink: 0,
                transition: 'transform 0.15s',
                transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
                color: 'var(--on-surface-variant)',
              }}
            />
            <Icon name="folder" size={14} style={{ flexShrink: 0, color: 'var(--on-surface-variant)' }} />
          </>
        ) : (
          <>
            <span style={{ width: 12, flexShrink: 0 }} />
            <Icon
              name={getFileIcon(node.name)}
              size={14}
              style={{
                flexShrink: 0,
                color: isActive ? 'var(--accent)' : 'var(--on-surface-variant)',
              }}
            />
          </>
        )}
        <span style={labelStyle}>{node.name}</span>
        <button style={deleteButtonStyle} onClick={handleDelete} title={node.type === 'folder' ? 'Deletar pasta' : 'Deletar arquivo'} type="button">
          <Icon name="trash" size={12} />
        </button>
      </div>
      {node.type === 'folder' &&
        isExpanded &&
        node.children.map((child) => (
          <TreeNodeItem
            key={child.fullPath}
            node={child}
            depth={depth + 1}
            activeFileId={activeFileId}
            expandedFolders={expandedFolders}
            onToggleFolder={onToggleFolder}
            onFileSelect={onFileSelect}
            onDeleteFile={onDeleteFile}
            onDeleteFolder={onDeleteFolder}
            onConfirmDelete={onConfirmDelete}
          />
        ))}
    </>
  );
};

export const SkillFileTree: React.FC<SkillFileTreeProps> = ({ files, activeFileId, onFileSelect, onCreateFile, onDeleteFile, onDeleteFolder }) => {
  const { confirm, dialogProps } = useConfirm();
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [isCreating, setIsCreating] = useState(false);
  const [newFilePath, setNewFilePath] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const tree = buildTree(files);

  const toggleFolder = (path: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  };

  const handleCreateClick = () => {
    setIsCreating(true);
    setNewFilePath('');
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleCreateKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      const trimmed = newFilePath.trim();
      if (trimmed) {
        onCreateFile(trimmed);
      }
      setIsCreating(false);
      setNewFilePath('');
    } else if (e.key === 'Escape') {
      setIsCreating(false);
      setNewFilePath('');
    }
  };

  const containerStyle: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    overflow: 'hidden',
  };

  const scrollAreaStyle: React.CSSProperties = {
    flex: 1,
    overflowY: 'auto',
    paddingTop: 'var(--spacing-1)',
    paddingBottom: 'var(--spacing-1)',
  };

  const footerStyle: React.CSSProperties = {
    borderTop: '1px solid var(--surface-container-low)',
    padding: 'var(--spacing-2)',
  };

  const createButtonStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 'var(--spacing-1)',
    background: 'none',
    border: '1px dashed var(--on-surface-variant)',
    borderRadius: 4,
    cursor: 'pointer',
    padding: '2px var(--spacing-2)',
    color: 'var(--on-surface-variant)',
    fontSize: 'var(--text-xs)',
    width: '100%',
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    background: 'var(--surface-container-low)',
    border: '1px solid var(--accent)',
    borderRadius: 4,
    padding: '2px var(--spacing-2)',
    color: 'var(--on-surface)',
    fontSize: 'var(--text-sm)',
    outline: 'none',
  };

  return (
    <div style={containerStyle}>
      <ConfirmDialog {...dialogProps} />
      <div style={scrollAreaStyle}>
        {tree.length === 0 && (
          <div
            style={{
              padding: 'var(--spacing-3)',
              textAlign: 'center',
              color: 'var(--on-surface-variant)',
            }}
          >
            <Typography variant="label" color="surface-variant">
              Nenhum arquivo
            </Typography>
          </div>
        )}
        {tree.map((node) => (
          <TreeNodeItem
            key={node.fullPath}
            node={node}
            depth={0}
            activeFileId={activeFileId}
            expandedFolders={expandedFolders}
            onToggleFolder={toggleFolder}
            onFileSelect={onFileSelect}
            onDeleteFile={onDeleteFile}
            onDeleteFolder={onDeleteFolder}
            onConfirmDelete={confirm}
          />
        ))}
      </div>
      <div style={footerStyle}>
        {isCreating ? (
          <input
            ref={inputRef}
            style={inputStyle}
            value={newFilePath}
            onChange={(e) => setNewFilePath(e.target.value)}
            onKeyDown={handleCreateKeyDown}
            onBlur={() => {
              setIsCreating(false);
              setNewFilePath('');
            }}
            placeholder="ex: scripts/meu-script.sh"
          />
        ) : (
          <button style={createButtonStyle} onClick={handleCreateClick} type="button">
            <Icon name="file" size={12} />+ Arquivo
          </button>
        )}
      </div>
    </div>
  );
};
