import { Icon } from '@/client/lilka/components/atoms/Icon/Icon';
import type { FileNode } from '../../../hooks/useFileTree';
import './FileTreeNode.css';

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
        className="file-tree-node"
        style={{ paddingLeft }}
        onClick={() => (node.isDirectory ? onDirectoryToggle(node.path) : onFileClick(node.path))}
      >
        <span className="file-tree-node__icon">
          {node.isDirectory && (
            <Icon name={node.isExpanded ? 'chevron-down' : 'chevron-right'} size={12} />
          )}
          <Icon name={iconName} size={14} />
        </span>
        <span className="file-tree-node__name">{node.name}</span>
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
