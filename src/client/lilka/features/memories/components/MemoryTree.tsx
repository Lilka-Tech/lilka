import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t } from '@/client/lilka/i18n';
import type { MemoryDirectoryEntryDto } from '@/server/lilka/memories/inbound/dtos/memory.dto';

export type MemoryDirectoryNode = MemoryDirectoryEntryDto;

export function filterMemoryDirectoryTree(entries: readonly MemoryDirectoryNode[], query: string): MemoryDirectoryNode[] {
  const term = query.trim().toLowerCase();
  if (!term) return [...entries];

  const filtered: MemoryDirectoryNode[] = [];
  for (const entry of entries) {
    const selfMatches = entry.name.toLowerCase().includes(term) || entry.relativePath.toLowerCase().includes(term);
    if (entry.kind === 'directory') {
      const matchingChildren = filterMemoryDirectoryTree(entry.children ?? [], term);
      if (selfMatches || matchingChildren.length > 0) {
        filtered.push({
          ...entry,
          children: selfMatches ? (entry.children ?? []) : matchingChildren,
        });
      }
      continue;
    }
    if (selfMatches) {
      filtered.push(entry);
    }
  }
  return filtered;
}

function countTreeItems(entries: readonly MemoryDirectoryNode[]): number {
  let count = 0;
  for (const entry of entries) {
    if (entry.kind === 'file') count += 1;
    else count += countTreeItems(entry.children ?? []);
  }
  return count;
}

export function MemoryTree({
  entries,
  selectedPath,
  onSelect,
  disabled = false,
  searchQuery = '',
}: {
  entries: readonly MemoryDirectoryNode[];
  selectedPath: string | null;
  onSelect: (relativePath: string) => void;
  disabled?: boolean;
  searchQuery?: string;
}) {
  const visible = filterMemoryDirectoryTree(entries, searchQuery);

  const renderNodes = (nodes: readonly MemoryDirectoryNode[]) => (
    <>
      {nodes.map((node) => {
        if (node.kind === 'directory') {
          const children = node.children ?? [];
          const fileCount = countTreeItems(children);
          return (
            <details key={`dir:${node.relativePath}`} open>
              <summary className="memory-tree-folder" title={node.relativePath}>
                <Icon name="Folder" size="sm" aria-hidden="true" />
                <span>{node.name}</span>
                <span className="memory-tree-folder-count">{fileCount}</span>
              </summary>
              <div className="memory-tree-children">
                {children.length > 0 ? renderNodes(children) : <div className="memory-tree-empty">{t('memory.dotagents.emptyFolder')}</div>}
              </div>
            </details>
          );
        }

        return (
          <button
            type="button"
            className="memory-tree-row"
            disabled={disabled}
            key={`file:${node.relativePath}`}
            aria-pressed={selectedPath === node.relativePath}
            title={node.relativePath}
            onClick={() => onSelect(node.relativePath)}
          >
            <Icon name="File" size="sm" aria-hidden="true" />
            <span>{node.name}</span>
          </button>
        );
      })}
    </>
  );

  return (
    <nav className="memory-tree" aria-label={t('memory.native.navigation')}>
      {visible.length === 0 ? (
        <div className="memory-tree-empty">{searchQuery.trim() ? 'Nenhum arquivo ou pasta encontrado.' : 'Nenhum arquivo em .agents/memories/ ainda.'}</div>
      ) : (
        renderNodes(visible)
      )}
    </nav>
  );
}
