import type React from 'react';
import { trpc } from '@/client/shared/service';
import { Icon } from '@/client/shared/components/atoms/Icon';
import './FileTreeNode.css';

const HIDDEN_ENTRIES = new Set(['node_modules', '.git', '.next', 'dist', '.turbo']);

interface FileTreeNodeProps {
  name: string;
  path: string;
  isDirectory: boolean;
  depth: number;
  expandedFolders: Set<string>;
  selectedFile: string | null;
  onToggleFolder: (path: string) => void;
  onSelectFile: (path: string) => void;
}

export const FileTreeNode: React.FC<FileTreeNodeProps> = ({
  name,
  path,
  isDirectory,
  depth,
  expandedFolders,
  selectedFile,
  onToggleFolder,
  onSelectFile,
}) => {
  const isExpanded = isDirectory && expandedFolders.has(path);

  const { data: children } = trpc.filesystemRouter.listDirectory.useQuery(path, {
    enabled: isDirectory && isExpanded,
  });

  const handleClick = () => {
    if (isDirectory) {
      onToggleFolder(path);
    } else {
      onSelectFile(path);
    }
  };

  const sortedChildren = children
    ?.filter((entry) => !entry.name.startsWith('.') && !HIDDEN_ENTRIES.has(entry.name))
    .sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) {
        return a.isDirectory ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });

  const isSelected = !isDirectory && selectedFile === path;

  return (
    <div>
      <div
        className={`file-tree-node${isSelected ? ' selected' : ''}`}
        style={{ paddingLeft: `${depth * 16}px` }}
        onClick={handleClick}
      >
        <span
          className={`file-tree-chevron${isExpanded ? ' expanded' : ''}${!isDirectory ? ' hidden' : ''}`}
        >
          <Icon name="chevron-right" size={12} />
        </span>
        <Icon
          name={isDirectory ? 'folder' : 'file'}
          size={14}
          style={{ marginRight: 4, flexShrink: 0 }}
        />
        <span className="file-tree-name">{name}</span>
      </div>
      {isExpanded && sortedChildren && (
        <div className="file-tree-children">
          {sortedChildren.map((entry) => (
            <FileTreeNode
              key={entry.name}
              name={entry.name}
              path={`${path}/${entry.name}`}
              isDirectory={entry.isDirectory}
              depth={depth + 1}
              expandedFolders={expandedFolders}
              selectedFile={selectedFile}
              onToggleFolder={onToggleFolder}
              onSelectFile={onSelectFile}
            />
          ))}
        </div>
      )}
    </div>
  );
};
