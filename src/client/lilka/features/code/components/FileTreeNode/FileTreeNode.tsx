import { Icon } from '@/client/lilka/components/atoms/Icon/Icon';
import type { FileNode } from '../../hooks/useFileTree';

interface FileTreeNodeProps {
  node: FileNode;
  depth: number;
  onFileClick: (path: string) => void;
  onDirectoryToggle: (path: string) => void;
}

export function FileTreeNode({ node, depth, onFileClick, onDirectoryToggle }: FileTreeNodeProps) {
  const paddingLeft = 12 + depth * 16;
  const iconName = node.isDirectory ? (node.isExpanded ? 'folder-open' : 'folder') : 'file';

  return (
    <>
      <button
        type="button"
        className="flex w-full cursor-pointer items-center gap-1 border-none bg-transparent py-[3px] text-left font-[var(--font-family-base)] text-xs text-[color:var(--on-surface)] hover:bg-[color:var(--surface-container-high)]"
        style={{ paddingLeft }}
        onClick={() => (node.isDirectory ? onDirectoryToggle(node.path) : onFileClick(node.path))}
      >
        <span className="flex flex-shrink-0 items-center gap-[2px] text-[color:var(--on-surface-variant)]">
          {node.isDirectory && (
            <Icon name={node.isExpanded ? 'chevron-down' : 'chevron-right'} size={12} />
          )}
          <Icon name={iconName} size={14} />
        </span>
        <span className="overflow-hidden text-ellipsis whitespace-nowrap">{node.name}</span>
      </button>
      {node.isDirectory &&
        node.isExpanded &&
        node.children?.map((child) => (
          <FileTreeNode
            key={child.path}
            node={child}
            depth={depth + 1}
            onFileClick={onFileClick}
            onDirectoryToggle={onDirectoryToggle}
          />
        ))}
    </>
  );
}
