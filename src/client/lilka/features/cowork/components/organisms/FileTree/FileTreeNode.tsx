import type React from 'react';
import { Icon } from '@/client/lilka/components/ui/icon';
import { cn } from '@/client/lilka/lib/utils';
import { useDirectoryListingData } from '@client/lilka/features/cowork/hooks/useDirectoryListingData';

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

export const FileTreeNode: React.FC<FileTreeNodeProps> = ({ name, path, isDirectory, depth, expandedFolders, selectedFile, onToggleFolder, onSelectFile }) => {
  const isExpanded = isDirectory && expandedFolders.has(path);

  const { entries: children } = useDirectoryListingData(path, isDirectory && isExpanded);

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
        role="treeitem"
        aria-expanded={isDirectory ? isExpanded : undefined}
        aria-selected={isSelected}
        tabIndex={0}
        className={cn(
          'flex cursor-pointer select-none items-center rounded-[var(--radius-sm)] py-[2px] transition-colors duration-100 outline-none',
          'hover:bg-surface-container-high',
          isSelected && 'bg-surface-container-highest',
        )}
        style={{ paddingLeft: `${depth * 16}px` }}
        onClick={handleClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleClick();
          }
        }}
      >
        <span
          className={cn(
            'flex h-4 w-4 items-center justify-center text-[var(--on-surface-variant)] transition-transform duration-150',
            isExpanded && 'rotate-90',
            !isDirectory && 'invisible',
          )}
        >
          <Icon name="chevron-right" size={12} />
        </span>
        <Icon name={isDirectory ? 'folder' : 'file'} size={14} style={{ marginRight: 4, flexShrink: 0 }} />
        <span className="overflow-hidden text-ellipsis whitespace-nowrap text-[length:var(--text-sm)]">{name}</span>
      </div>
      {isExpanded && sortedChildren && (
        <div className="flex flex-col">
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
