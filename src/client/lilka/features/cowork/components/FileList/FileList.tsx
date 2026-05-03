import { type CSSProperties, type DragEvent, type MouseEvent, useMemo } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { FileSystemIconGlyph } from '@/client/lilka/components/molecules/FileSystemIcon';
import type { GitTreeStatus } from '@/client/lilka/features/workspace-files';
import { LILKA_FILE_CONTEXT_MIME } from '@/client/lilka/hooks/useAttachments';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';
import type { EnrichedFile } from '../../types';
import type { FileGridBucket } from '../FileGrid';

export interface FileListProps {
  files: EnrichedFile[];
  buckets?: FileGridBucket[];
  selectedPath: string | null;
  favoritePaths?: ReadonlySet<string>;
  iconForFile: (file: EnrichedFile) => IconName;
  resolvedIconForFile?: (file: EnrichedFile) => ResolvedIcon | undefined;
  gitStatusForFile?: (file: EnrichedFile) => GitTreeStatus | null;
  onSelect: (file: EnrichedFile) => void;
  onOpenDirectory?: (file: EnrichedFile) => void;
  onOpenFile?: (file: EnrichedFile) => void;
  onFileContextMenu?: (file: EnrichedFile, event: MouseEvent<HTMLTableRowElement>) => void;
  onFolderContextMenu?: (file: EnrichedFile, event: MouseEvent<HTMLTableRowElement>) => void;
}

const tableStyle: CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 12.5,
  tableLayout: 'fixed',
};

const headerCellStyle: CSSProperties = {
  padding: '8px 12px',
  textAlign: 'left',
  fontSize: 10.5,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  color: 'var(--lk-fg-3)',
  fontWeight: 600,
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  position: 'sticky',
  top: 0,
};

const rowStyle: CSSProperties = {
  borderBottom: '1px solid var(--lk-divider)',
  cursor: 'pointer',
  transition: 'background 80ms ease',
};

const cellStyle: CSSProperties = {
  padding: '6px 12px',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

const groupRowStyle: CSSProperties = {
  ...cellStyle,
  paddingTop: 14,
  paddingBottom: 6,
  fontSize: 10.5,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  color: 'var(--lk-fg-4)',
  fontWeight: 600,
  background: 'var(--lk-bg)',
};

function formatSize(bytes?: number): string {
  if (bytes == null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

function formatMtime(mtime?: string): string {
  if (!mtime) return '—';
  try {
    const date = new Date(mtime);
    return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return mtime;
  }
}

function startFileDrag(event: DragEvent<HTMLTableRowElement>, file: EnrichedFile): void {
  if (file.isDirectory) return;
  event.dataTransfer.effectAllowed = 'copy';
  event.dataTransfer.setData(LILKA_FILE_CONTEXT_MIME, JSON.stringify({ path: file.path, name: file.name }));
  event.dataTransfer.setData('text/plain', file.path);
}

/**
 * FileList — compact Finder-style list view of enriched files. Renders the
 * same data as FileGrid but in tabular form: icon, name, size, modified.
 * Directory rows trigger `onOpenDirectory`; file rows just
 * update `selectedPath`.
 */
export function FileList({
  files,
  buckets,
  selectedPath,
  favoritePaths,
  iconForFile,
  resolvedIconForFile,
  gitStatusForFile,
  onSelect,
  onOpenDirectory,
  onOpenFile,
  onFileContextMenu,
  onFolderContextMenu,
}: FileListProps) {
  const groups = useMemo(() => (buckets && buckets.length > 0 ? buckets : files.length > 0 ? [{ label: 'Todos', files }] : []), [buckets, files]);
  const rows = useMemo(() => groups.flatMap((group) => group.files), [groups]);

  return (
    <div style={{ height: '100%', overflowY: 'auto' }}>
      <table style={tableStyle}>
        <colgroup>
          <col style={{ width: '60%' }} />
          <col style={{ width: '20%' }} />
          <col style={{ width: '20%' }} />
        </colgroup>
        <thead>
          <tr>
            <th style={headerCellStyle}>Nome</th>
            <th style={headerCellStyle}>Tamanho</th>
            <th style={headerCellStyle}>Modificado</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={3} style={{ ...cellStyle, textAlign: 'center', padding: 24, color: 'var(--lk-fg-3)' }}>
                Pasta vazia.
              </td>
            </tr>
          )}
          {groups.map((group) => (
            <GroupRows
              key={group.label}
              group={group}
              selectedPath={selectedPath}
              favoritePaths={favoritePaths}
              iconForFile={iconForFile}
              resolvedIconForFile={resolvedIconForFile}
              gitStatusForFile={gitStatusForFile}
              onSelect={onSelect}
              onOpenDirectory={onOpenDirectory}
              onOpenFile={onOpenFile}
              onFileContextMenu={onFileContextMenu}
              onFolderContextMenu={onFolderContextMenu}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface GroupRowsProps {
  group: FileGridBucket;
  selectedPath: string | null;
  favoritePaths?: ReadonlySet<string>;
  iconForFile: (file: EnrichedFile) => IconName;
  resolvedIconForFile?: (file: EnrichedFile) => ResolvedIcon | undefined;
  gitStatusForFile?: (file: EnrichedFile) => GitTreeStatus | null;
  onSelect: (file: EnrichedFile) => void;
  onOpenDirectory?: (file: EnrichedFile) => void;
  onOpenFile?: (file: EnrichedFile) => void;
  onFileContextMenu?: (file: EnrichedFile, event: MouseEvent<HTMLTableRowElement>) => void;
  onFolderContextMenu?: (file: EnrichedFile, event: MouseEvent<HTMLTableRowElement>) => void;
}

function GroupRows({
  group,
  selectedPath,
  favoritePaths,
  iconForFile,
  resolvedIconForFile,
  gitStatusForFile,
  onSelect,
  onOpenDirectory,
  onOpenFile,
  onFileContextMenu,
  onFolderContextMenu,
}: GroupRowsProps) {
  return (
    <>
      <tr>
        <td colSpan={3} style={groupRowStyle}>
          {group.label}
        </td>
      </tr>
      {group.files.map((file) => {
        const selected = selectedPath === file.path;
        const gitStatus = gitStatusForFile?.(file) ?? null;
        const deleted = gitStatus?.kind === 'deleted';
        return (
          <tr
            key={file.path}
            onClick={() => onSelect(file)}
            onDoubleClick={() => {
              if (file.isDirectory && onOpenDirectory) onOpenDirectory(file);
              if (!file.isDirectory && onOpenFile) onOpenFile(file);
            }}
            onContextMenu={(event) => {
              if (onFileContextMenu) onFileContextMenu(file, event);
              else if (file.isDirectory && onFolderContextMenu) onFolderContextMenu(file, event);
            }}
            draggable={!file.isDirectory && !deleted}
            onDragStart={(event) => startFileDrag(event, file)}
            style={{
              ...rowStyle,
              background: selected
                ? 'var(--lk-accent-soft)'
                : gitStatus && gitStatus.kind !== 'ignored'
                  ? `color-mix(in srgb, ${gitStatus.color} 7%, transparent)`
                  : 'transparent',
              borderLeft: gitStatus ? `2px solid ${gitStatus.color}` : '2px solid transparent',
            }}
            title={gitStatus ? `${file.name} (${gitStatus.title})` : file.name}
          >
            <td style={{ ...cellStyle, display: 'flex', alignItems: 'center', gap: 8 }}>
              <FileSystemIconGlyph icon={iconForFile(file)} resolvedIcon={resolvedIconForFile?.(file)} isDirectory={file.isDirectory} />
              <span
                style={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  color: deleted ? 'var(--lk-fg-4)' : undefined,
                  textDecoration: deleted ? 'line-through' : 'none',
                }}
              >
                {file.name}
              </span>
              {gitStatus && (
                <span style={{ width: 16, flexShrink: 0, color: gitStatus.color, fontSize: 10, fontWeight: 700, textAlign: 'center' }} title={gitStatus.title}>
                  {gitStatus.label}
                </span>
              )}
              {file.isDirectory && favoritePaths?.has(file.path) && (
                <Icon name="StarF" size="sm" fill="currentColor" style={{ color: selected ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }} />
              )}
            </td>
            <td style={{ ...cellStyle, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)' }}>{file.isDirectory ? '—' : formatSize(file.size)}</td>
            <td style={{ ...cellStyle, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)' }}>{formatMtime(file.mtime)}</td>
          </tr>
        );
      })}
    </>
  );
}
