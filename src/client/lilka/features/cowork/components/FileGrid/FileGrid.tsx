import type { CSSProperties, MouseEvent } from 'react';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import type { GitTreeStatus } from '@/client/lilka/features/workspace-files';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';
import type { EnrichedFile } from '../../types';
import { FileTile } from './FileTile';

export interface FileGridBucket {
  label: string;
  files: EnrichedFile[];
}

export interface FileGridProps {
  buckets: FileGridBucket[];
  selectedPath: string | null;
  favoritePaths?: ReadonlySet<string>;
  iconForFile: (file: EnrichedFile) => IconName;
  resolvedIconForFile?: (file: EnrichedFile) => ResolvedIcon | undefined;
  gitStatusForFile?: (file: EnrichedFile) => GitTreeStatus | null;
  onSelect: (path: string) => void;
  /** Optional; when set, fires on double-click (e.g. to open folders). */
  onOpen?: (path: string) => void;
  onFileContextMenu?: (file: EnrichedFile, event: MouseEvent<HTMLButtonElement>) => void;
  onFolderContextMenu?: (file: EnrichedFile, event: MouseEvent<HTMLButtonElement>) => void;
}

const sectionHeaderStyle: CSSProperties = {
  fontSize: 10.5,
  color: 'var(--lk-fg-4)',
  fontWeight: 600,
  marginBottom: 10,
  overflowWrap: 'anywhere',
};

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(136px, 1fr))',
  gap: 8,
  minWidth: 0,
};

/**
 * FileGrid — renders date-bucketed sections of `FileTile`s. Bucketing is done
 * by the page (see `groupByDate` in `CoworkPage`) so the grid stays a dumb
 * presenter and the empty/loading states are owned by the caller.
 * Mirrors mock `FileGrid` (cowork-mode.jsx:224-230) with additional section
 * headers (Hoje / Ontem / Semana passada).
 */
export function FileGrid({
  buckets,
  selectedPath,
  favoritePaths,
  iconForFile,
  resolvedIconForFile,
  gitStatusForFile,
  onSelect,
  onOpen,
  onFileContextMenu,
  onFolderContextMenu,
}: FileGridProps) {
  if (buckets.length === 0) {
    return (
      <EmptyState
        icon="Folder"
        title="Nenhum item visível"
        description="Esta pasta não tem arquivos que passem pelos filtros atuais. Ajuste a busca, mostre itens ocultos ou escolha outra pasta no painel lateral."
        density="fill"
        role="status"
      />
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
      {buckets.map((bucket) => (
        <section key={bucket.label} style={{ minWidth: 0 }}>
          <div style={sectionHeaderStyle}>{bucket.label}</div>
          <div style={gridStyle}>
            {bucket.files.map((file) => (
              <FileTile
                key={file.path}
                file={file}
                iconName={iconForFile(file)}
                resolvedIcon={resolvedIconForFile?.(file)}
                gitStatus={gitStatusForFile?.(file) ?? null}
                selected={selectedPath === file.path}
                favorite={file.isDirectory && favoritePaths?.has(file.path)}
                onClick={() => onSelect(file.path)}
                onDoubleClick={onOpen ? () => onOpen(file.path) : undefined}
                onContextMenu={
                  onFileContextMenu
                    ? (event) => onFileContextMenu(file, event)
                    : file.isDirectory && onFolderContextMenu
                      ? (event) => onFolderContextMenu(file, event)
                      : undefined
                }
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
