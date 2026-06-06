import { type CSSProperties, type DragEvent, type KeyboardEvent, type MouseEvent, useMemo } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { FileSystemIconGlyph } from '@/client/lilka/components/molecules/FileSystemIcon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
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
  minWidth: 620,
  borderCollapse: 'collapse',
  fontSize: 12.5,
  tableLayout: 'fixed',
};

const headerCellStyle: CSSProperties = {
  padding: '8px 12px',
  textAlign: 'left',
  fontSize: 10.5,
  color: 'var(--lk-fg-3)',
  fontWeight: 600,
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  position: 'sticky',
  top: 0,
  zIndex: 1,
};

const rowStyle: CSSProperties = {
  borderBottom: '1px solid var(--lk-divider)',
  cursor: 'pointer',
  transition: 'background 80ms ease',
  minHeight: 44,
};

const cellStyle: CSSProperties = {
  padding: '7px 12px',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  verticalAlign: 'middle',
};

const groupRowStyle: CSSProperties = {
  ...cellStyle,
  paddingTop: 14,
  paddingBottom: 6,
  fontSize: 10.5,
  color: 'var(--lk-fg-4)',
  fontWeight: 600,
  background: 'var(--lk-bg)',
};

const nameStackStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  minWidth: 0,
  flex: '1 1 auto',
};

const nameTextStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
  color: 'var(--lk-fg)',
};

const pathTextStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
  color: 'var(--lk-fg-3)',
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 10.5,
  lineHeight: 1.35,
  direction: 'ltr',
  unicodeBidi: 'plaintext',
};

const actionCellStyle: CSSProperties = {
  ...cellStyle,
  padding: '4px 8px',
  textAlign: 'right',
};

const actionButtonStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 6,
  minWidth: 44,
  minHeight: 44,
  padding: '0 10px',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
  background: 'var(--lk-panel)',
  color: 'var(--lk-fg-2)',
  fontFamily: 'var(--lk-ff)',
  fontSize: 11.5,
  fontWeight: 600,
  cursor: 'pointer',
};

const unavailableActionStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: 44,
  minHeight: 44,
  color: 'var(--lk-fg-4)',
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
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return '—';
  }
}

function startFileDrag(event: DragEvent<HTMLTableRowElement>, file: EnrichedFile): void {
  if (file.isDirectory) return;
  event.dataTransfer.effectAllowed = 'copy';
  event.dataTransfer.setData(LILKA_FILE_CONTEXT_MIME, JSON.stringify({ path: file.path, name: file.name }));
  event.dataTransfer.setData('text/plain', file.path);
}

function openFileEntry(file: EnrichedFile, onOpenDirectory?: (file: EnrichedFile) => void, onOpenFile?: (file: EnrichedFile) => void): void {
  if (file.isDirectory) {
    onOpenDirectory?.(file);
    return;
  }
  onOpenFile?.(file);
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

  if (rows.length === 0) {
    return (
      <div style={{ height: '100%', display: 'flex', minWidth: 0 }}>
        <EmptyState
          icon="List"
          title="Nenhum item visível"
          description="A lista não encontrou arquivos com os filtros atuais. Ajuste a busca, mostre itens ocultos ou escolha outra pasta no painel lateral."
          density="fill"
          role="status"
        />
      </div>
    );
  }

  return (
    <div style={{ height: '100%', overflow: 'auto', minWidth: 0 }}>
      <table aria-label="Lista de arquivos" style={tableStyle}>
        <colgroup>
          <col style={{ width: '52%' }} />
          <col style={{ width: '16%' }} />
          <col style={{ width: '18%' }} />
          <col style={{ width: 92 }} />
        </colgroup>
        <thead>
          <tr>
            <th style={headerCellStyle}>Nome</th>
            <th style={headerCellStyle}>Tamanho</th>
            <th style={headerCellStyle}>Modificado</th>
            <th style={{ ...headerCellStyle, textAlign: 'right' }}>Ações</th>
          </tr>
        </thead>
        <tbody>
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
        <td colSpan={4} style={groupRowStyle}>
          {group.label}
        </td>
      </tr>
      {group.files.map((file) => {
        const selected = selectedPath === file.path;
        const gitStatus = gitStatusForFile?.(file) ?? null;
        const deleted = gitStatus?.kind === 'deleted';
        const canOpen = file.isDirectory ? Boolean(onOpenDirectory) : Boolean(onOpenFile);
        const actionLabel = file.isDirectory ? 'Abrir pasta' : 'Abrir arquivo';
        const selectedLabel = selected ? ', selecionado' : '';
        const statusLabel = gitStatus ? `, Git: ${gitStatus.title}` : '';
        const favoriteLabel = file.isDirectory && favoritePaths?.has(file.path) ? ', favorito' : '';
        const rowLabel = `${file.isDirectory ? 'Pasta' : 'Arquivo'} ${file.name}, caminho ${file.path}${statusLabel}${favoriteLabel}${selectedLabel}`;
        const handleOpen = () => openFileEntry(file, onOpenDirectory, onOpenFile);
        const handleRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            onSelect(file);
            if (canOpen) handleOpen();
          }
          if (event.key === ' ') {
            event.preventDefault();
            onSelect(file);
          }
        };

        return (
          <tr
            key={file.path}
            tabIndex={0}
            aria-label={rowLabel}
            aria-current={selected ? 'true' : undefined}
            onClick={() => onSelect(file)}
            onDoubleClick={() => {
              handleOpen();
            }}
            onKeyDown={handleRowKeyDown}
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
              boxShadow: gitStatus ? `inset 0 0 0 1px ${gitStatus.color}` : undefined,
            }}
            title={gitStatus ? `${file.path} (${gitStatus.title})` : file.path}
          >
            <td style={{ ...cellStyle, display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <FileSystemIconGlyph icon={iconForFile(file)} resolvedIcon={resolvedIconForFile?.(file)} isDirectory={file.isDirectory} selected={selected} />
              <span style={nameStackStyle}>
                <span
                  style={{
                    ...nameTextStyle,
                    color: deleted ? 'var(--lk-fg-4)' : nameTextStyle.color,
                    textDecoration: deleted ? 'line-through' : 'none',
                  }}
                >
                  {file.name}
                </span>
                <span style={pathTextStyle}>{file.path}</span>
              </span>
              {gitStatus && (
                <span
                  style={{
                    width: 20,
                    minHeight: 20,
                    flexShrink: 0,
                    color: gitStatus.color,
                    fontSize: 10,
                    fontWeight: 700,
                    textAlign: 'center',
                    lineHeight: '20px',
                    borderRadius: 'var(--lk-r-xs)',
                    background: `color-mix(in srgb, ${gitStatus.color} 10%, transparent)`,
                  }}
                  title={gitStatus.title}
                >
                  {gitStatus.label}
                </span>
              )}
              {file.isDirectory && favoritePaths?.has(file.path) && (
                <Icon
                  name="StarF"
                  size="sm"
                  aria-label="Pasta favorita"
                  fill="currentColor"
                  style={{ flexShrink: 0, color: selected ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }}
                />
              )}
            </td>
            <td style={{ ...cellStyle, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)' }}>{file.isDirectory ? '—' : formatSize(file.size)}</td>
            <td style={{ ...cellStyle, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)' }}>{formatMtime(file.mtime)}</td>
            <td style={actionCellStyle}>
              {canOpen && !deleted ? (
                <button
                  type="button"
                  aria-label={`${actionLabel}: ${file.name}`}
                  title={`${actionLabel}: ${file.path}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelect(file);
                    handleOpen();
                  }}
                  style={actionButtonStyle}
                >
                  <Icon name={file.isDirectory ? 'FolderOpen' : 'File'} size="sm" aria-hidden="true" />
                  <span>{file.isDirectory ? 'Abrir' : 'Ver'}</span>
                </button>
              ) : (
                <span title="Sem ação de abertura disponível" style={unavailableActionStyle}>
                  —
                </span>
              )}
            </td>
          </tr>
        );
      })}
    </>
  );
}
